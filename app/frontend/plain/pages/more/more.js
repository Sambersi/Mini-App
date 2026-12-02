// Страница «ещё»: показ кнопки входа в админку только администраторам
document.addEventListener('DOMContentLoaded', async () => {
  const btn = $('admin-enter');
  if (!btn || !userId) return;
  try {
    const r = await fetch(`${API}/api/admin/check/${userId}`);
    if (!r.ok) return;
    const u = await r.json();
    if (u.isAdmin) btn.classList.remove('hidden');
  } catch (e) { console.error(e); }
});