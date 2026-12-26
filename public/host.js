const socket = io();

let roomCode = localStorage.getItem('mafia_host_code') || null;

const el = (id) => document.getElementById(id);

function showToast(msg) {
  const t = el('errorToast');
  if (!t) return;
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3500);
}

function phaseInfo(state) {
  const map = {
    lobby: { label: 'بانتظار اللاعبين', day: 'اللوبي', title: 'امسح رمز الـ QR من هاتفك للانضمام', sub: 'وجّه كاميرا الهاتف نحو الباركود الكبير أو اضغط عليه لتكبيره بملء الشاشة.' },
    night: { label: 'الليل — تنفيذ المهمات', day: `الليلة ${state.dayNumber}`, title: `الليلة ${state.dayNumber} — المدينة نائمة`, sub: 'ينتقل تلقائياً للنهار فور انتهاء جميع اللاعبين من مهماتهم السرية.' },
    day: { label: 'النهار — النقاش', day: `اليوم ${state.dayNumber}`, title: `اليوم ${state.dayNumber} — وقت النقاش`, sub: `${state.events[0]?.text || 'ناقشوا ما حدث وحددوا المشتبه به!'} — اضغط «بدء التصويت الآن» بعد انتهاء النقاش.` },
    voting: { label: 'النهار — التصويت', day: `اليوم ${state.dayNumber}`, title: 'التصويت الجماعي جارٍ الآن', sub: 'ينتهي التصويت تلقائياً فور تصويت الجميع، أو يمكنك إنهاؤه من الزر أدناه.' },
    ended: { label: 'انتهت اللعبة', day: 'النتيجة النهائية', title: state.winner?.team === 'town' ? '🎉 فازت المدينة!' : state.winner?.team === 'mafia' ? '💀 فازت المافيا!' : '⚖️ تعادل!', sub: state.winner?.reason || '' }
  };
  return map[state.phase] || map.lobby;
}

function openQrModal() {
  const modalImg = el('modalQrImage');
  if (!modalImg || modalImg.classList.contains('hidden')) return;
  el('qrModal')?.classList.remove('hidden');
}

function closeQrModal() {
  el('qrModal')?.classList.add('hidden');
}

function renderHost(state) {
  roomCode = state.code;
  localStorage.setItem('mafia_host_code', roomCode);

  ['roomCodeText', 'bigRoomCode', 'modalRoomCode'].forEach((id) => {
    const node = el(id);
    if (node) node.textContent = state.code;
  });

  ['qrImage', 'bigQrImage', 'modalQrImage'].forEach((id) => {
    const img = el(id);
    if (!img) return;
    if (state.qrDataUrl) {
      img.src = state.qrDataUrl;
      img.classList.remove('hidden');
    } else {
      img.classList.add('hidden');
    }
  });

  ['joinUrlText', 'modalJoinUrl'].forEach((id) => {
    const node = el(id);
    if (node) node.textContent = state.joinUrl;
  });

  const ipSel = el('ipSelect');
  if (ipSel) {
    ipSel.classList.toggle('hidden', Boolean(state.isPublicUrl));
    if (Array.isArray(state.lanIps)) {
      const currentIps = Array.from(ipSel.options).map((o) => o.value).join(',');
      if (currentIps !== state.lanIps.join(',')) {
        ipSel.innerHTML = '';
        state.lanIps.forEach((ip) => {
          const opt = document.createElement('option');
          opt.value = ip;
          opt.textContent = ip;
          ipSel.appendChild(opt);
        });
      }
      ipSel.value = state.activeIp;
    }
  }

  const info = phaseInfo(state);
  if (el('phaseBadge')) el('phaseBadge').textContent = info.label;
  if (el('dayBadge')) el('dayBadge').textContent = info.day;
  if (el('bannerTitle')) el('bannerTitle').textContent = info.title;
  if (el('bannerSub')) el('bannerSub').textContent = info.sub;

  el('lobbyQrCard')?.classList.toggle('hidden', state.phase !== 'lobby');
  el('lobbyControls')?.classList.toggle('hidden', state.phase !== 'lobby');
  el('newGameBtn')?.classList.toggle('hidden', state.phase === 'lobby');
  if (state.phase !== 'lobby') closeQrModal();

  const advBtn = el('advancePhaseBtn');
  if (advBtn) {
    advBtn.classList.toggle('hidden', !['night', 'day', 'voting'].includes(state.phase));
    if (state.phase === 'night') advBtn.textContent = 'إنهاء الليل وإظهار النتيجة';
    else if (state.phase === 'day') advBtn.textContent = 'بدء التصويت الآن';
    else if (state.phase === 'voting') advBtn.textContent = 'إنهاء التصويت وإعلان النتيجة';
  }

  if (state.phase === 'lobby' && state.settings) {
    if (el('optGodfather')) el('optGodfather').checked = state.settings.enableGodfather;
    if (el('optSilencer')) el('optSilencer').checked = state.settings.enableSilencer;
    if (el('optGrandma')) el('optGrandma').checked = state.settings.enableGrandma;
    if (el('optSniper')) el('optSniper').checked = state.settings.enableSniper;
  }

  if (el('progressText')) {
    if (state.phase === 'night') {
      el('progressText').textContent = `أنهى مهمته: ${state.progress.done} / ${state.progress.total}`;
    } else if (state.phase === 'voting') {
      el('progressText').textContent = `صوّت: ${state.progress.done} / ${state.progress.total}`;
    } else {
      el('progressText').textContent = '';
    }
  }

  if (el('playerCount')) el('playerCount').textContent = state.players.length;
  const grid = el('playersGrid');
  if (grid) {
    grid.innerHTML = '';
    state.players.forEach((p) => {
      const card = document.createElement('div');
      card.className = `player-card${p.alive ? '' : ' dead'}${p.silencedToday ? ' silenced' : ''}`;

      const dot = document.createElement('span');
      dot.className = `offline-dot${p.connected ? '' : ' off'}`;
      dot.title = p.connected ? 'متصل' : 'منقطع';
      card.appendChild(dot);

      const kick = document.createElement('button');
      kick.className = 'kick-btn';
      kick.textContent = '✕';
      kick.title = 'إخراج اللاعب';
      kick.onclick = () => {
        if (confirm(`هل تريد إخراج ${p.name}؟`)) {
          socket.emit('host:kickPlayer', { code: roomCode, playerId: p.id });
        }
      };
      card.appendChild(kick);

      const av = document.createElement('div');
      av.className = 'avatar';
      av.textContent = p.avatar;
      card.appendChild(av);

      const nm = document.createElement('div');
      nm.className = 'pname';
      nm.textContent = p.name;
      card.appendChild(nm);

      const st = document.createElement('div');
      st.className = 'pstatus';
      st.textContent = p.alive ? 'حي' : 'تم إقصاؤه';
      card.appendChild(st);

      if (p.alive && p.silencedToday) {
        const sl = document.createElement('span');
        sl.className = 'silenced-tag';
        sl.textContent = '🤫 مُسكَت';
        card.appendChild(sl);
      }
      if (state.phase === 'voting' && p.voteCount > 0) {
        const vb = document.createElement('span');
        vb.className = 'vote-badge';
        vb.textContent = `${p.voteCount} أصوات`;
        card.appendChild(vb);
      }
      if (state.phase === 'ended' && p.role) {
        const rr = document.createElement('div');
        rr.className = 'role-reveal';
        rr.textContent = `${p.role.emoji} ${p.role.name}`;
        card.appendChild(rr);
      }

      grid.appendChild(card);
    });
  }

  const wBox = el('winnerBanner');
  if (wBox) {
    wBox.classList.toggle('hidden', state.phase !== 'ended');
    if (state.phase === 'ended' && state.winner) {
      el('winnerTitle').textContent = info.title;
      el('winnerReason').textContent = state.winner.reason;
      const rev = el('revealedRolesGrid');
      rev.innerHTML = '';
      state.players.forEach((p) => {
        if (!p.role) return;
        const chip = document.createElement('span');
        chip.className = 'revealed-chip';
        chip.textContent = `${p.avatar} ${p.name}: ${p.role.emoji} ${p.role.name}`;
        rev.appendChild(chip);
      });
    }
  }

  const evList = el('eventsList');
  if (evList) {
    evList.innerHTML = '';
    state.events.forEach((ev) => {
      const li = document.createElement('li');
      li.className = ev.type || '';
      li.textContent = ev.text;
      evList.appendChild(li);
    });
  }

  const bar = el('roleSummaryBar');
  if (bar) {
    if (state.phase === 'lobby') {
      bar.textContent = `عدد اللاعبين المنضمين: ${state.players.length} (الحد الأدنى 4 لاعبين)`;
    } else {
      const s = state.roleSummary;
      const parts = [
        `عدد اللاعبين: ${state.players.length}`,
        `المافيا: ${s.mafiaTeam}`,
        `المحقق: ${s.detective}`,
        `الطبيب: ${s.doctor}`
      ];
      if (s.grandma > 0) parts.push(`الجدة: ${s.grandma}`);
      if (s.sniper > 0) parts.push(`القنّاص: ${s.sniper}`);
      parts.push(`المواطنون: ${s.citizen}`);
      bar.textContent = parts.join('  |  ');
    }
  }
}

function pushSettings() {
  if (!roomCode) return;
  socket.emit('host:updateSettings', {
    code: roomCode,
    settings: {
      enableGodfather: Boolean(el('optGodfather')?.checked),
      enableSilencer: Boolean(el('optSilencer')?.checked),
      enableGrandma: Boolean(el('optGrandma')?.checked),
      enableSniper: Boolean(el('optSniper')?.checked)
    }
  });
}

['optGodfather', 'optSilencer', 'optGrandma', 'optSniper']
  .forEach((id) => el(id)?.addEventListener('change', pushSettings));

el('ipSelect')?.addEventListener('change', (e) => {
  socket.emit('host:setIp', { code: roomCode, ip: e.target.value });
});

el('startGameBtn')?.addEventListener('click', () => {
  socket.emit('host:startGame', { code: roomCode }, (res) => {
    if (res && !res.ok) showToast(res.error);
  });
});

el('advancePhaseBtn')?.addEventListener('click', () => {
  socket.emit('host:advancePhase', { code: roomCode });
});

el('newGameBtn')?.addEventListener('click', () => {
  socket.emit('host:newGame', { code: roomCode });
});

el('zoomQrBtn')?.addEventListener('click', openQrModal);
el('bigQrImage')?.addEventListener('click', openQrModal);
el('qrImage')?.addEventListener('click', openQrModal);
el('closeQrModalBtn')?.addEventListener('click', closeQrModal);
el('qrModal')?.addEventListener('click', (e) => {
  if (e.target === el('qrModal')) closeQrModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeQrModal();
});

socket.on('host:state', renderHost);

socket.on('connect', () => {
  const origin = window.location.origin;
  if (roomCode) {
    socket.emit('host:reconnect', { code: roomCode, origin }, (res) => {
      if (!res || !res.ok) {
        socket.emit('host:create', { origin });
      }
    });
  } else {
    socket.emit('host:create', { origin });
  }
});

socket.on('connect_error', () => {
  showToast('تعذر الاتصال بالسيرفر — تأكد أن node server.js شغّال.');
});
