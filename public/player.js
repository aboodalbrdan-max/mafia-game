const socket = io();
const AVATARS = ['🕶️', '🕵️', '👨', '👩', '🧔', '🎩', '👩‍💼', '🧢', '🦊', '🐺'];

let selectedAvatar = AVATARS[0];
let roomCode = localStorage.getItem('mafia_player_room') || '';
let playerId = localStorage.getItem('mafia_player_id') || '';
let selectedNightTarget = null;
let selectedVoteTarget = null;
let latestState = null;
let cardRevealed = false;

const el = (id) => document.getElementById(id);

function showToast(msg) {
  const t = el('errorToast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3200);
}

const params = new URLSearchParams(window.location.search);
const urlRoom = params.get('room') ? params.get('room').toUpperCase() : '';
if (urlRoom) {
  el('joinCode').value = urlRoom;
} else if (roomCode) {
  el('joinCode').value = roomCode;
}

const avPicker = el('avatarPicker');
AVATARS.forEach((av) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `av-btn${av === selectedAvatar ? ' selected' : ''}`;
  btn.textContent = av;
  btn.onclick = () => {
    selectedAvatar = av;
    avPicker.querySelectorAll('.av-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
  };
  avPicker.appendChild(btn);
});

function showView(viewId) {
  ['viewJoin', 'viewLobby', 'viewCard', 'viewNight', 'viewDay', 'viewDead', 'viewEnd']
    .forEach((id) => el(id).classList.toggle('hidden', id !== viewId));
}

function fillRoleData(prefix, role, teammates) {
  if (!role) return;
  el(`${prefix}Emoji`).textContent = role.emoji;
  el(`${prefix}Name`).textContent = role.name;
  el(`${prefix}Desc`).textContent = role.desc;
  const pill = el(`${prefix}Team`);
  pill.textContent = role.teamLabel;
  pill.className = `team-pill${role.team === 'town' ? ' town' : ''}`;

  const box = el(prefix === 'miniRole' ? 'miniTeammatesBox' : 'teammatesBox');
  if (!box) return;
  if (teammates && teammates.length) {
    box.classList.remove('hidden');
    const text = teammates.map((t) => `${t.avatar} ${t.name} (${t.roleName})`).join('، ');
    if (prefix === 'miniRole') {
      box.textContent = 'شركاؤك في المافيا: ' + text;
    } else {
      const listEl = el('teammatesList');
      if (listEl) listEl.textContent = text;
    }
  } else {
    box.classList.add('hidden');
  }
}

function renderNight(state) {
  const me = state.me;
  if (!me.role) return;
  const role = me.role.key;

  const titles = {
    mafia: 'مهمة المافيا: اختر الضحية',
    godfather: 'مهمة العرّاب: اختر الضحية (صوتك يحسم التعادل)',
    silencer: 'مهمة المُسكِت: اختر لاعباً لإسكاته غداً',
    doctor: 'مهمة الطبيب: اختر لاعباً لحمايته',
    detective: 'مهمة المحقق: اختر لاعباً لفحصه',
    sniper: me.sniperAmmo > 0 ? 'مهمة القنّاص: رصاصتك الوحيدة' : 'استهلكت رصاصتك — سؤال للتمويه',
    grandma: 'الليل — توقع من هو المافيا',
    citizen: 'الليل — توقع من هو المافيا'
  };
  const descs = {
    mafia: 'صوّت مع شركائك على هدف واحد من خارج المافيا.',
    godfather: 'إذا اختلف أفراد المافيا فاختيارك هو الذي ينفّذ.',
    silencer: 'لن يتمكن اللاعب المُسكَت من التصويت في النهار القادم.',
    doctor: 'لا يمكنك حماية نفس اللاعب ليلتين متتاليتين.',
    detective: 'ستصلك النتيجة سراً هنا فور التأكيد (العرّاب يظهر كبريء).',
    sniper: me.sniperAmmo > 0 ? 'يمكنك إطلاق النار على لاعب أو تخطي الليلة.' : 'سؤالك الآن للتمويه فقط حتى لا ينكشف دورك.',
    grandma: 'ليس لك حركة فعلية بالليل. اختر أي اسم واضغط تأكيد للتمويه حتى لا يعرف أحد أنك الجدة!',
    citizen: 'اختر أي لاعب تشتبه به واضغط تأكيد حتى يلمس الجميع هواتفهم في نفس الوقت.'
  };

  el('nightTitle').textContent = titles[role] || 'الليل';
  el('nightDesc').textContent = descs[role] || '';

  if (role === 'detective' && state.detectiveReport) {
    el('detectiveReportBox').classList.remove('hidden');
    const r = state.detectiveReport;
    el('detectiveReportText').textContent = `الليلة ${r.day}: ${r.targetName} — النتيجة: ${r.isMafia ? '⚠️ مافيا!' : '✅ بريء'}`;
  } else {
    el('detectiveReportBox').classList.add('hidden');
  }

  const list = el('nightOptions');
  const confirmBtn = el('nightConfirmBtn');
  const waiting = el('nightWaiting');

  if (state.hasActedNight) {
    list.classList.add('hidden');
    confirmBtn.classList.add('hidden');
    waiting.classList.remove('hidden');
    return;
  }

  list.classList.remove('hidden');
  confirmBtn.classList.remove('hidden');
  waiting.classList.add('hidden');
  list.innerHTML = '';

  const candidates = state.players.filter((p) => {
    if (!p.alive) return false;
    if ((role === 'mafia' || role === 'godfather') && p.isMafiaMate) return false;
    if (role !== 'doctor' && role !== 'mafia' && role !== 'godfather' && p.id === me.id && (role === 'detective' || role === 'sniper' || role === 'silencer')) return false;
    return true;
  });

  if (role === 'sniper' && me.sniperAmmo > 0) {
    const skipBtn = document.createElement('button');
    skipBtn.className = `option-item${selectedNightTarget === 'skip' ? ' selected' : ''}`;
    skipBtn.textContent = '⏭️ تخطي هذه الليلة (الاحتفاظ بالرصاصة)';
    skipBtn.onclick = () => {
      selectedNightTarget = 'skip';
      list.querySelectorAll('.option-item').forEach((b) => b.classList.remove('selected'));
      skipBtn.classList.add('selected');
    };
    list.appendChild(skipBtn);
  }

  candidates.forEach((p) => {
    const btn = document.createElement('button');
    const disabled = role === 'doctor' && p.id === me.lastProtectedId;
    btn.className = `option-item${selectedNightTarget === p.id ? ' selected' : ''}`;
    btn.disabled = disabled;
    const label = p.id === me.id ? `${p.avatar} ${p.name} (أنت)` : `${p.avatar} ${p.name}`;
    btn.textContent = disabled ? `${label} — محمي الليلة الماضية` : label;
    btn.onclick = () => {
      selectedNightTarget = p.id;
      list.querySelectorAll('.option-item').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
    };
    list.appendChild(btn);
  });
}

function renderDay(state) {
  const me = state.me;
  el('dayTitle').textContent = state.phase === 'voting' ? `التصويت — اليوم ${state.dayNumber}` : `النقاش — اليوم ${state.dayNumber}`;
  el('dayEventBox').textContent = state.events[0]?.text || 'ناقشوا ما حدث وحددوا المشتبه به.';

  el('silencedNotice').classList.toggle('hidden', !me.silencedToday);

  if (state.phase !== 'voting' || me.silencedToday) {
    el('voteSection').classList.add('hidden');
    el('voteWaiting').classList.add('hidden');
    return;
  }

  if (state.myDayVote) {
    el('voteSection').classList.add('hidden');
    el('voteWaiting').classList.remove('hidden');
    return;
  }

  el('voteSection').classList.remove('hidden');
  el('voteWaiting').classList.add('hidden');

  const list = el('voteOptions');
  list.innerHTML = '';
  state.players.filter((p) => p.alive).forEach((p) => {
    const btn = document.createElement('button');
    btn.className = `option-item${selectedVoteTarget === p.id ? ' selected' : ''}`;
    const nameSpan = document.createElement('span');
    nameSpan.textContent = p.id === me.id ? `${p.avatar} ${p.name} (أنت)` : `${p.avatar} ${p.name}`;
    btn.appendChild(nameSpan);
    if (p.voteCount > 0) {
      const vc = document.createElement('span');
      vc.className = 'vote-count-pill';
      vc.textContent = `${p.voteCount} أصوات`;
      btn.appendChild(vc);
    }
    btn.onclick = () => {
      selectedVoteTarget = p.id;
      list.querySelectorAll('.option-item').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
    };
    list.appendChild(btn);
  });
}

function renderState(state) {
  latestState = state;
  roomCode = state.code;
  localStorage.setItem('mafia_player_room', roomCode);

  if (state.phase === 'lobby') {
    el('playerHeader').classList.add('hidden');
    el('lobbyAvatar').textContent = state.me.avatar;
    el('lobbyName').textContent = state.me.name;
    el('lobbyRoomCode').textContent = state.code;
    showView('viewLobby');
    return;
  }

  el('playerHeader').classList.remove('hidden');
  const pLabels = { night: 'الليل', day: 'النقاش', voting: 'التصويت', ended: 'انتهت' };
  el('headerPhase').textContent = pLabels[state.phase] || '';
  el('headerDay').textContent = state.dayNumber ? `اليوم ${state.dayNumber}` : '';

  fillRoleData('role', state.me.role, state.teammates);
  fillRoleData('miniRole', state.me.role, state.teammates);

  if (state.phase === 'ended') {
    el('endTitle').textContent = state.winner?.team === 'town' ? '🎉 فازت المدينة!' : state.winner?.team === 'mafia' ? '💀 فازت المافيا!' : '⚖️ تعادل!';
    el('endReason').textContent = state.winner?.reason || '';
    const list = el('endRolesList');
    list.innerHTML = '';
    state.players.forEach((p) => {
      if (!p.role) return;
      const row = document.createElement('div');
      row.className = 'end-role-row';
      const s1 = document.createElement('span');
      s1.textContent = `${p.avatar} ${p.name}`;
      const s2 = document.createElement('span');
      s2.textContent = `${p.role.emoji} ${p.role.name}`;
      row.append(s1, s2);
      list.appendChild(row);
    });
    showView('viewEnd');
    return;
  }

  if (!state.me.alive) {
    showView('viewDead');
    return;
  }

  const seenKey = `mafia_seen_${state.code}_${state.gameId}_${state.me.id}`;
  if (state.phase === 'night' && !localStorage.getItem(seenKey)) {
    cardRevealed = false;
    el('cardFront').classList.remove('hidden');
    el('cardBack').classList.add('hidden');
    showView('viewCard');
    return;
  }

  if (state.phase === 'night') {
    renderNight(state);
    showView('viewNight');
  } else {
    renderDay(state);
    showView('viewDay');
  }
}

el('joinBtn').addEventListener('click', () => {
  const code = el('joinCode').value.trim().toUpperCase();
  const name = el('joinName').value.trim();
  el('joinError').textContent = '';
  socket.emit('player:join', { code, name, avatar: selectedAvatar, playerId }, (res) => {
    if (!res || !res.ok) {
      el('joinError').textContent = res?.error || 'تعذر الانضمام.';
      return;
    }
    roomCode = res.code;
    playerId = res.playerId;
    localStorage.setItem('mafia_player_room', roomCode);
    localStorage.setItem('mafia_player_id', playerId);
  });
});

el('roleCard').addEventListener('click', () => {
  cardRevealed = !cardRevealed;
  el('cardFront').classList.toggle('hidden', cardRevealed);
  el('cardBack').classList.toggle('hidden', !cardRevealed);
});

el('goNightBtn').addEventListener('click', () => {
  if (!latestState) return;
  localStorage.setItem(`mafia_seen_${latestState.code}_${latestState.gameId}_${latestState.me.id}`, '1');
  selectedNightTarget = null;
  renderState(latestState);
});

el('nightConfirmBtn').addEventListener('click', () => {
  if (!selectedNightTarget) return showToast('اختر لاعباً أولاً.');
  socket.emit('player:nightAction', { code: roomCode, playerId, targetId: selectedNightTarget }, (res) => {
    if (!res || !res.ok) showToast(res?.error || 'تعذر تنفيذ القرار.');
    else selectedNightTarget = null;
  });
});

el('voteConfirmBtn').addEventListener('click', () => {
  if (!selectedVoteTarget) return showToast('اختر لاعباً أو اضغط تخطي التصويت.');
  socket.emit('player:vote', { code: roomCode, playerId, targetId: selectedVoteTarget }, (res) => {
    if (!res || !res.ok) showToast(res?.error || 'تعذر التصويت.');
    else selectedVoteTarget = null;
  });
});

el('voteSkipBtn').addEventListener('click', () => {
  socket.emit('player:vote', { code: roomCode, playerId, targetId: 'skip' }, (res) => {
    if (!res || !res.ok) showToast(res?.error || 'تعذر التخطي.');
  });
});

el('miniCardBtn').addEventListener('click', () => el('miniCardModal').classList.remove('hidden'));
el('closeMiniCardBtn').addEventListener('click', () => el('miniCardModal').classList.add('hidden'));

socket.on('player:state', renderState);
socket.on('room:error', ({ message }) => {
  localStorage.removeItem('mafia_player_room');
  localStorage.removeItem('mafia_player_id');
  roomCode = '';
  playerId = '';
  showToast(message);
  showView('viewJoin');
});

if (roomCode && playerId && (!urlRoom || urlRoom === roomCode)) {
  socket.emit('player:reconnect', { code: roomCode, playerId }, (res) => {
    if (!res || !res.ok) {
      localStorage.removeItem('mafia_player_room');
      localStorage.removeItem('mafia_player_id');
      roomCode = '';
      playerId = '';
    }
  });
}
