'use strict';

const {randomUUID} = require('node:crypto');
const {authorize, readJson} = require('./broadcastDrafts');
const {isTechAdmin} = require('./techAccounts');
const LEASE_MS = 90000;
const {sendWithRateLimitRetry, isUnreachable} = require('./broadcastRetry');

function createBroadcastDelivery(runtime, {runTransaction, drafts, now = Date.now}) {
  async function getRun(id) {
    const row = await runtime.one('SELECT * FROM broadcast_runs WHERE id=?', [id]);
    return row ? {...row, data: readJson(row.snapshot)} : null;
  }
  async function interrupt(id, token, expiredOnly = false) {
    return runTransaction(async () => {
      const run = await runtime.one('SELECT worker_token,lease_until_ms,state FROM broadcast_runs WHERE id=? FOR UPDATE', [id]);
      if (run?.worker_token !== token || !['queued', 'running', 'stopping'].includes(run.state) || (expiredOnly && Number(run.lease_until_ms) >= now())) return false;
      await runtime.execute("UPDATE broadcast_deliveries SET state='unknown',finished_ms=?,error_code='INTERRUPTED' WHERE run_id=? AND state='inflight'", [now(), id]);
      await runtime.execute("UPDATE broadcast_deliveries SET state='skipped',finished_ms=?,error_code='INTERRUPTED' WHERE run_id=? AND state='pending'", [now(), id]);
      await runtime.execute("UPDATE broadcast_runs SET state='interrupted',finished_ms=? WHERE id=?", [now(), id]);
      return true;
    });
  }
  const api = {
    async startBroadcastRun(actorId, actorName, nonce) {
      authorize(actorId);
      return runTransaction(async () => {
        const session = await runtime.one('SELECT preview_json FROM broadcast_editor_sessions WHERE actor_id=? FOR UPDATE', [String(actorId)]);
        const preview = session?.preview_json ? readJson(session.preview_json) : null;
        if (!preview || preview.nonce !== nonce || now() - Number(preview.createdMs) > 600000) throw new Error('Откройте новый предпросмотр.');
        const draft = await runtime.one('SELECT revision,actor_id,actor_name FROM broadcast_drafts WHERE id=? FOR UPDATE', [preview.id]);
        if (!draft || String(draft.revision) !== String(preview.revision) || draft.actor_id !== String(actorId)) throw new Error('Черновик изменён, повторите предпросмотр.');
        const fresh = await drafts.prepareBroadcastPreview(actorId);
        const ids = list => list.map(chat => chat.chat_id).sort().join(',');
        if (ids(fresh.targets) !== ids(preview.targets) || ids(fresh.testTargets) !== ids(preview.testTargets)) throw new Error('Получатели изменились, повторите предпросмотр.');
        if (!preview.testTargets.length) throw new Error('Нет разрешённых тестовых получателей.');
        await runtime.execute('INSERT INTO broadcast_runs(id,draft_id,author_id,author_name,confirmed_by,confirmed_name,created_ms,snapshot) VALUES (?,?,?,?,?,?,?,?)',
          [nonce, preview.id, draft.actor_id, draft.actor_name, String(actorId), actorName, now(), JSON.stringify(preview)]);
        for (const target of preview.testTargets) {
          for (let index = 0; index < preview.data.parts.length; index++) {
            await runtime.execute('INSERT INTO broadcast_deliveries(run_id,target_id,part_index) VALUES (?,?,?)', [nonce, target.chat_id, index]);
          }
        }
        await runtime.execute('UPDATE broadcast_editor_sessions SET preview_json=NULL WHERE actor_id=?', [String(actorId)]);
        return nonce;
      });
    },
    async stopBroadcastRun(actorId, id) {
      authorize(actorId);
      await runTransaction(async () => {
        const run = await runtime.one('SELECT state FROM broadcast_runs WHERE id=? FOR UPDATE', [id]);
        if (!run || !['queued', 'running', 'stopping'].includes(run.state)) return;
        await runtime.execute("UPDATE broadcast_runs SET state=IF(state='queued','stopped','stopping'),stopped_by=COALESCE(stopped_by,?),stopped_ms=COALESCE(stopped_ms,?) WHERE id=?", [String(actorId), now(), id]);
        await runtime.execute("UPDATE broadcast_deliveries SET state='skipped',finished_ms=?,error_code='STOPPED' WHERE run_id=? AND state='pending'", [now(), id]);
        await runtime.execute("UPDATE broadcast_runs SET finished_ms=? WHERE id=? AND state='stopped'", [now(), id]);
      });
    },
    async recoverBroadcastRuns() {
      const expired = await runtime.many("SELECT id,worker_token FROM broadcast_runs WHERE state IN ('queued','running','stopping') AND lease_until_ms<? AND created_ms<?", [now(), now() - LEASE_MS]);
      const recovered = [];
      for (const run of expired) if (await interrupt(run.id, run.worker_token, true)) recovered.push(run.id);
      return recovered;
    },
    async getBroadcastRun(actorId, id) {
      authorize(actorId);
      await api.recoverBroadcastRuns();
      const run = await getRun(id);
      if (!run) return null;
      const deliveries = await runtime.many('SELECT * FROM broadcast_deliveries WHERE run_id=? ORDER BY target_id,part_index', [id]);
      return {...run, deliveries};
    },
    async listBroadcastRuns(actorId, page = 0) {
      authorize(actorId);
      await api.recoverBroadcastRuns();
      const offset = Math.max(0, Math.trunc(Number(page) || 0)) * 8;
      return runtime.many('SELECT id,author_name,confirmed_name,created_ms,state,snapshot FROM broadcast_runs ORDER BY created_ms DESC,id LIMIT 8 OFFSET ' + offset);
    },
    async processBroadcastRun(id, {send, pause = ms => new Promise(resolve => setTimeout(resolve, ms)), onProgress = async () => {}}) {
      const token = randomUUID();
      const claimed = await runtime.execute("UPDATE broadcast_runs SET state='running',worker_token=?,lease_until_ms=? WHERE id=? AND state='queued'", [token, now() + LEASE_MS, id]);
      if (!claimed.changes) return false;
      try {
        const snapshot = await getRun(id);
        for (const target of snapshot.data.testTargets) {
          for (let index = 0; index < snapshot.data.data.parts.length; index++) {
            const ready = await runTransaction(async () => {
              const run = await runtime.one('SELECT state,worker_token FROM broadcast_runs WHERE id=? FOR UPDATE', [id]);
              if (run?.worker_token !== token || run.state !== 'running') return false;
              if (!isTechAdmin(snapshot.confirmed_by)) return false;
              const allowed = await drafts.getBroadcastTestAllowlist(snapshot.confirmed_by);
              if (!allowed.includes(target.chat_id)) {
                await runtime.execute("UPDATE broadcast_deliveries SET state='skipped',finished_ms=?,error_code='ACCESS_CHANGED' WHERE run_id=? AND target_id=? AND state='pending'", [now(), id, target.chat_id]);
                return false;
              }
              const updated = await runtime.execute("UPDATE broadcast_deliveries SET state='inflight' WHERE run_id=? AND target_id=? AND part_index=? AND state='pending'", [id, target.chat_id, index]);
              await runtime.execute('UPDATE broadcast_runs SET lease_until_ms=? WHERE id=?', [now() + LEASE_MS, id]);
              return Boolean(updated.changes);
            });
            if (!ready) break;
            try {
              const result = await sendWithRateLimitRetry(() => send(target.chat_id, snapshot.data.data.parts[index]), {
                pause,
                isActive: async () => {
                  if (!isTechAdmin(snapshot.confirmed_by)) return false;
                  const allowed = await drafts.getBroadcastTestAllowlist(snapshot.confirmed_by);
                  if (!allowed.includes(target.chat_id)) return false;
                  const lease = await runtime.execute("UPDATE broadcast_runs SET lease_until_ms=? WHERE id=? AND worker_token=? AND state='running'", [now() + LEASE_MS, id, token]);
                  return Boolean(lease.changes);
                },
                onRetry: async () => {
                  await runtime.execute("UPDATE broadcast_deliveries SET error_code='WAITING_429' WHERE run_id=? AND target_id=? AND part_index=? AND state='inflight'", [id, target.chat_id, index]);
                  await onProgress(id);
                },
              });
              if (result.cancelled) {
                await runtime.execute("UPDATE broadcast_deliveries SET state='skipped',finished_ms=?,error_code='STOPPED_OR_ACCESS_CHANGED' WHERE run_id=? AND target_id=? AND part_index=? AND state='inflight'", [now(), id, target.chat_id, index]);
                break;
              }
              const message = result.message;
              if (!Number.isSafeInteger(message?.message_id)) throw new Error('UNKNOWN_RESPONSE');
              await runtime.execute("UPDATE broadcast_deliveries SET state='sent',message_id=?,finished_ms=?,error_code=IF(error_code='WAITING_429','RETRIED_429',error_code) WHERE run_id=? AND target_id=? AND part_index=? AND state='inflight'", [message.message_id, now(), id, target.chat_id, index]);
            } catch (error) {
              const code = error.response?.error_code;
              const knownFailure = Number.isInteger(code) && code >= 400 && code < 500;
              await runtime.execute('UPDATE broadcast_deliveries SET state=?,finished_ms=?,error_code=? WHERE run_id=? AND target_id=? AND part_index=? AND state=\'inflight\'',
                [isUnreachable(error) ? 'skipped' : knownFailure ? 'failed' : 'unknown', now(), knownFailure ? 'TELEGRAM_' + code : 'DELIVERY_UNCERTAIN', id, target.chat_id, index]);
              if (!knownFailure) { await interrupt(id, token); return true; }
              await runtime.execute("UPDATE broadcast_deliveries SET state='skipped',finished_ms=?,error_code='PREVIOUS_PART_FAILED' WHERE run_id=? AND target_id=? AND state='pending'", [now(), id, target.chat_id]);
              break;
            }
            await onProgress(id);
            await pause(target.chat_id.startsWith('-') ? 3200 : 1100);
          }
        }
        await runTransaction(async () => {
          const run = await runtime.one('SELECT state,worker_token FROM broadcast_runs WHERE id=? FOR UPDATE', [id]);
          if (run?.worker_token !== token || !['running', 'stopping'].includes(run.state)) return;
          await runtime.execute("UPDATE broadcast_deliveries SET state='skipped',finished_ms=?,error_code='ACCESS_CHANGED' WHERE run_id=? AND state='pending'", [now(), id]);
          await runtime.execute('UPDATE broadcast_runs SET state=?,finished_ms=? WHERE id=?', [run.state === 'stopping' ? 'stopped' : 'completed', now(), id]);
        });
        return true;
      } catch (error) {
        await interrupt(id, token);
        throw error;
      }
    },
  };
  return api;
}
module.exports = {createBroadcastDelivery, LEASE_MS};
