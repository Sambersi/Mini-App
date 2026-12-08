const wheelSound = (() => {
  const key = 'fbot-wheel-sound';
  let enabled = true;
  let audio;
  let output;
  let lastTick = 0;
  function restore() {
    try { enabled = localStorage.getItem(key) !== 'off'; } catch {}
    if (output) output.gain.value = enabled ? 0.42 : 0;
  }
  restore();
  window.addEventListener('pageshow', restore);
  window.addEventListener('storage', event => { if (event.key === key) restore(); });

  function setEnabled(value) {
    enabled = value;
    try { localStorage.setItem(key, value ? 'on' : 'off'); } catch {}
    if (output) output.gain.value = value ? 0.42 : 0;
  }

  function unlock() {
    if (!enabled) return;
    try {
      if (!audio) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        audio = new Audio();
        output = audio.createGain();
        output.gain.value = 0.42;
        output.connect(audio.destination);
      }
      if (audio.state !== 'running') audio.resume().catch(() => {});
    } catch {}
  }

  function tone(start, frequency, end, duration, level, type = 'sine') {
    if (!enabled || audio?.state !== 'running' || document.hidden) return;
    const at = audio.currentTime + start;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.frequency.exponentialRampToValueAtTime(end, at + duration);
    gain.gain.setValueAtTime(0.001, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    oscillator.connect(gain).connect(output);
    oscillator.start(at);
    oscillator.stop(at + duration);
  }

  function tick(strength) {
    const now = performance.now();
    if (now - lastTick < 48) return;
    lastTick = now;
    tone(0, 880 + 540 * strength, 610, 0.055, 0.08 + strength * 0.14, 'triangle');
    tone(0, 235, 112, 0.033, 0.08 + strength * 0.06);
  }

  function start() {
    tone(0, 165, 380, 0.16, 0.18, 'triangle');
    tone(0.04, 330, 660, 0.18, 0.09);
  }

  function reward(mega) {
    const notes = mega ? [392, 494, 587, 784] : [523, 659, 784];
    notes.forEach((note, index) => {
      tone(index * 0.09, note, note * 0.999, 0.38, 0.15, 'triangle');
      tone(index * 0.09, note * 2, note * 1.998, 0.24, 0.055);
    });
    tone(0, 148, 98, 0.23, 0.12);
  }

  function bet(){tone(0,1046,880,.075,.09,'triangle');tone(.055,1568,1319,.1,.07);}
  function loss(){tone(0,294,220,.2,.08,'triangle');tone(.13,220,147,.24,.065);}
  function bonus(value){
    tone(0,110,48,.45,.43,'triangle');
    const root=value===7?392:587;
    [1,1.5,2].forEach((ratio,i)=>tone(.06+i*.08,root*ratio,root*ratio*.99,.65,.16,'triangle'));
  }
  let airBuffer;
  function whoosh(){
    if(!enabled||audio?.state!=='running'||document.hidden)return;
    if(!airBuffer){airBuffer=audio.createBuffer(1,Math.ceil(audio.sampleRate*.4),audio.sampleRate);const data=airBuffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;}
    const source=audio.createBufferSource(),filter=audio.createBiquadFilter(),gain=audio.createGain(),at=audio.currentTime;
    source.buffer=airBuffer;filter.type='highpass';filter.frequency.setValueAtTime(350,at);filter.frequency.exponentialRampToValueAtTime(5000,at+.35);
    gain.gain.setValueAtTime(.001,at);gain.gain.exponentialRampToValueAtTime(.5,at+.08);gain.gain.exponentialRampToValueAtTime(.001,at+.4);
    source.connect(filter).connect(gain).connect(output);source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();};source.start(at);source.stop(at+.4);
  }
  return { bet, loss, bonus, whoosh, isEnabled: () => enabled, setEnabled, unlock, tick, start, reward };
})();
