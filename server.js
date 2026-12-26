const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>لعبة المافيا التفاعلية</title>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;700&display=swap" rel="stylesheet" />
      <style>
        body { margin: 0; font-family: 'Cairo', sans-serif; background: #0d0c10; color: #f5efe6; display: flex; min-height: 100vh; align-items: center; justify-content: center; }
        .box { background: #18161d; border: 1px solid #352f3d; border-radius: 18px; padding: 36px; text-align: center; max-width: 420px; width: 90%; }
        h1 { color: #d4af37; margin: 0 0 12px; }
        p { color: #b8b2c4; margin-bottom: 24px; }
        a { display: block; padding: 14px; margin: 12px 0; border-radius: 12px; text-decoration: none; font-weight: 700; font-size: 1.05rem; }
        .host { background: #9b1c24; color: #fff; }
        .player { background: #d4af37; color: #111; }
      </style>
    </head>
    <body>
      <div class="box">
        <h1>لعبة المافيا</h1>
        <p>اختر نوع الجهاز للمتابعة</p>
        <a class="host" href="/host.html">شاشة العرض الرئيسية (التلفزيون / اللابتوب)</a>
        <a class="player" href="/player.html">دخول لاعب (الهاتف)</a>
      </div>
    </body>
    </html>
  `);
});

// ===== تعريف الأدوار =====
const ROLES = {
  mafia: {
    key: 'mafia',
    name: 'مافيا',
    team: 'mafia',
    teamLabel: 'فريق المافيا',
    emoji: '🔫',
    desc: 'اعمل مع شركائك في الخفاء واختر ضحية كل ليلة لإقصائها. تفوز المافيا عندما يتساوى عددكم مع بقية الأحياء.'
  },
  godfather: {
    key: 'godfather',
    name: 'العرّاب',
    team: 'mafia',
    teamLabel: 'فريق المافيا',
    emoji: '🎩',
    desc: 'زعيم المافيا: صوتك يحسم التعادل بين أفراد المافيا ليلاً، وإذا فحصك المحقق تظهر له كـ "بريء".'
  },
  silencer: {
    key: 'silencer',
    name: 'المُسكِت',
    team: 'mafia',
    teamLabel: 'فريق المافيا',
    emoji: '🤫',
    desc: 'من فريق المافيا: اختر لاعباً كل ليلة لمنعه من الكلام والتصويت في النهار التالي. (تصوت المافيا على الضحية أيضاً عبر أفرادها الآخرين).'
  },
  doctor: {
    key: 'doctor',
    name: 'الطبيب',
    team: 'town',
    teamLabel: 'فريق المدينة',
    emoji: '🩺',
    desc: 'اختر لاعباً كل ليلة لحمايته من هجوم المافيا أو القنّاص. لا يمكنك حماية نفس اللاعب ليلتين متتاليتين.'
  },
  detective: {
    key: 'detective',
    name: 'المحقق',
    team: 'town',
    teamLabel: 'فريق المدينة',
    emoji: '🕵️',
    desc: 'افحص لاعباً واحداً كل ليلة لتعرف إن كان من المافيا أم بريئاً. النتيجة تظهر لك وحدك سراً.'
  },
  sniper: {
    key: 'sniper',
    name: 'القنّاص',
    team: 'town',
    teamLabel: 'فريق المدينة',
    emoji: '🎯',
    desc: 'تملك رصاصة واحدة فقط طوال اللعبة. يمكنك ليلاً إطلاق النار على لاعب تشك به أو اختيار تخطي.'
  },
  grandma: {
    key: 'grandma',
    name: 'الجدة',
    team: 'town',
    teamLabel: 'فريق المدينة',
    emoji: '👵',
    desc: 'ليس لك حركة فعلية بالليل. إذا هاجمتك المافيا ليلاً: يموت أحد أفرادهم معك (وإن حماك الطبيب تعيشين ويموت أحدهم برضه!).'
  },
  citizen: {
    key: 'citizen',
    name: 'مواطن',
    team: 'town',
    teamLabel: 'فريق المدينة',
    emoji: '🧑',
    desc: 'قوتك في النقاش والتصويت نهاراً لكشف المافيا وحماية المدينة قبل فوات الأوان.'
  }
};

const isMafiaTeam = (role) => role === 'mafia' || role === 'godfather' || role === 'silencer';

// ===== أدوات مساعدة =====
function getLanIps() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    const isVirtual = /virtual|vmware|vbox|wsl|hyper-v|vethernet|loopback/i.test(name);
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push({ ip: net.address, name, isVirtual });
      }
    }
  }
  candidates.sort((a, b) => {
    if (a.isVirtual !== b.isVirtual) return a.isVirtual ? 1 : -1;
    const aHome = /^192\.168\./.test(a.ip) ? 0 : /^10\./.test(a.ip) ? 1 : 2;
    const bHome = /^192\.168\./.test(b.ip) ? 0 : /^10\./.test(b.ip) ? 1 : 2;
    return aHome - bHome;
  });
  return candidates.length ? candidates.map((c) => c.ip) : ['localhost'];
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sanitizeOrigin(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.origin;
  } catch {
    return '';
  }
}

function isLoopbackOrigin(origin) {
  try {
    const u = new URL(origin);
    return (
      u.hostname === 'localhost' ||
      u.hostname === '127.0.0.1' ||
      u.hostname === '::1' ||
      u.hostname === '[::1]'
    );
  } catch {
    return true;
  }
}

const rooms = new Map();

function getPlayer(room, id) {
  return room.players.find((p) => p.id === id) || null;
}

function clearAutoAdvance(room) {
  if (room.autoAdvanceHandle) {
    clearTimeout(room.autoAdvanceHandle);
    room.autoAdvanceHandle = null;
  }
}

function scheduleAutoAdvance(room, expectedPhase, callback) {
  clearAutoAdvance(room);
  room.autoAdvanceHandle = setTimeout(() => {
    room.autoAdvanceHandle = null;
    if (room.phase === expectedPhase) callback();
  }, 1800);
}

async function refreshQr(room) {
  const ip = room.activeIp || getLanIps()[0];
  room.activeIp = ip;

  const envBase = sanitizeOrigin(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '');
  const hostOrigin = sanitizeOrigin(room.hostOrigin || '');
  const usePublic = Boolean(envBase || (hostOrigin && !isLoopbackOrigin(hostOrigin)));
  const baseUrl = envBase || (usePublic ? hostOrigin : `http://${ip}:${PORT}`);

  room.isPublicUrl = usePublic;
  room.joinUrl = `${baseUrl}/player.html?room=${room.code}`;
  try {
    room.qrDataUrl = await QRCode.toDataURL(room.joinUrl, {
      margin: 2,
      width: 600,
      color: { dark: '#000000', light: '#ffffff' }
    });
  } catch (err) {
    room.qrDataUrl = '';
  }
}

function resetNightActions(room) {
  room.nightActions = {
    mafiaVotes: {},
    doctorTarget: null,
    detectiveTarget: null,
    detectiveResultSent: false,
    silencerTarget: null,
    sniperTarget: null,
    submitted: {}
  };
}

function computeVoteCounts(room) {
  const counts = {};
  for (const targetId of Object.values(room.dayVotes)) {
    counts[targetId] = (counts[targetId] || 0) + 1;
  }
  return counts;
}

function getProgress(room) {
  if (room.phase === 'night') {
    const alive = room.players.filter((p) => p.alive);
    const done = alive.filter((p) => room.nightActions.submitted[p.id]).length;
    return { done, total: alive.length };
  }
  if (room.phase === 'voting') {
    const voters = room.players.filter((p) => p.alive && !p.silencedToday);
    const done = voters.filter((p) => room.dayVotes[p.id]).length;
    return { done, total: voters.length };
  }
  return { done: 0, total: 0 };
}

function getRoleSummary(room) {
  const summary = { mafiaTeam: 0, doctor: 0, detective: 0, sniper: 0, grandma: 0, citizen: 0 };
  for (const p of room.players) {
    if (!p.role) continue;
    if (isMafiaTeam(p.role)) summary.mafiaTeam++;
    else if (summary[p.role] !== undefined) summary[p.role]++;
  }
  return summary;
}

function assignRoles(room) {
  const n = room.players.length;
  let mafiaCount = 1;
  if (n >= 7 && n <= 10) mafiaCount = 2;
  else if (n >= 11) mafiaCount = Math.max(3, Math.floor(n / 4));

  const pool = [];
  let mLeft = mafiaCount;
  if (mafiaCount >= 2 && room.settings.enableGodfather && mLeft > 0) {
    pool.push('godfather');
    mLeft--;
  }
  if (mafiaCount >= 2 && room.settings.enableSilencer && mLeft > 0) {
    pool.push('silencer');
    mLeft--;
  }
  while (mLeft > 0) {
    pool.push('mafia');
    mLeft--;
  }

  let townSlots = n - pool.length;
  if (townSlots > 0) { pool.push('detective'); townSlots--; }
  if (townSlots > 0) { pool.push('doctor'); townSlots--; }
  if (room.settings.enableGrandma && townSlots > 0) { pool.push('grandma'); townSlots--; }
  if (room.settings.enableSniper && townSlots > 0) { pool.push('sniper'); townSlots--; }
  while (townSlots > 0) { pool.push('citizen'); townSlots--; }

  const shuffledRoles = shuffle(pool);
  room.players.forEach((p, idx) => {
    p.role = shuffledRoles[idx];
    p.alive = true;
    p.silencedToday = false;
    p.lastProtectedId = null;
    p.sniperAmmo = p.role === 'sniper' ? 1 : 0;
  });
}

function checkWinner(room) {
  const aliveMafia = room.players.filter((p) => p.alive && isMafiaTeam(p.role)).length;
  const aliveTown = room.players.filter((p) => p.alive && !isMafiaTeam(p.role)).length;

  if (aliveMafia === 0 && aliveTown === 0) {
    return { team: 'draw', reason: 'سقط آخر فرد من المافيا وآخر فرد من المدينة في نفس الليلة!' };
  }
  if (aliveMafia === 0) {
    return { team: 'town', reason: 'تم القضاء على جميع أفراد المافيا! فازت المدينة.' };
  }
  if (aliveMafia >= aliveTown) {
    return { team: 'mafia', reason: 'تساوى عدد المافيا مع بقية اللاعبين أو فاقهم! فازت المافيا.' };
  }
  return null;
}

function startNight(room) {
  clearAutoAdvance(room);
  room.dayNumber += 1;
  room.phase = 'night';
  room.dayVotes = {};
  resetNightActions(room);
  room.players.forEach((p) => { p.silencedToday = false; });

  room.events.unshift({
    day: room.dayNumber,
    type: 'phase',
    text: `حلّ الليل رقم ${room.dayNumber} — نفّذ مهمتك السرية على هاتفك الآن.`
  });

  broadcastRoom(room);
}

function resolveMafiaTarget(room) {
  const aliveMafiaIds = new Set(
    room.players.filter((p) => p.alive && isMafiaTeam(p.role)).map((p) => p.id)
  );
  const tally = {};
  let godfatherChoice = null;

  for (const [voterId, targetId] of Object.entries(room.nightActions.mafiaVotes)) {
    if (!aliveMafiaIds.has(voterId)) continue;
    const voter = getPlayer(room, voterId);
    const target = getPlayer(room, targetId);
    if (!target || !target.alive || isMafiaTeam(target.role)) continue;
    tally[targetId] = (tally[targetId] || 0) + 1;
    if (voter && voter.role === 'godfather') godfatherChoice = targetId;
  }

  const entries = Object.entries(tally);
  if (!entries.length) return null;
  const max = Math.max(...entries.map(([, c]) => c));
  const tied = entries.filter(([, c]) => c === max).map(([id]) => id);
  if (tied.length === 1) return tied[0];
  if (godfatherChoice && tied.includes(godfatherChoice)) return godfatherChoice;
  return tied[Math.floor(Math.random() * tied.length)];
}

function resolveNight(room) {
  if (room.phase !== 'night') return;
  clearAutoAdvance(room);

  // 1) المُسكِت
  let silencedPlayer = null;
  if (room.nightActions.silencerTarget) {
    const silencer = room.players.find((p) => p.alive && p.role === 'silencer');
    const target = getPlayer(room, room.nightActions.silencerTarget);
    if (silencer && target && target.alive) {
      target.silencedToday = true;
      silencedPlayer = target;
    }
  }

  // 2) الطبيب
  const doctor = room.players.find((p) => p.alive && p.role === 'doctor');
  let protectedId = null;
  if (doctor) {
    const chosen = getPlayer(room, room.nightActions.doctorTarget);
    if (chosen && chosen.alive && chosen.id !== doctor.lastProtectedId) {
      protectedId = chosen.id;
      doctor.lastProtectedId = protectedId;
    } else {
      doctor.lastProtectedId = null;
    }
  }

  // 3) القنّاص
  let sniperTargetId = null;
  const sniper = room.players.find((p) => p.alive && p.role === 'sniper');
  if (sniper && sniper.sniperAmmo > 0 && room.nightActions.sniperTarget && room.nightActions.sniperTarget !== 'skip') {
    const target = getPlayer(room, room.nightActions.sniperTarget);
    if (target && target.alive) {
      sniperTargetId = target.id;
      sniper.sniperAmmo = 0;
    }
  }

  // 4) المافيا + قاعدة الجدة
  const deadIds = new Set();
  const mafiaTargetId = resolveMafiaTarget(room);

  if (mafiaTargetId) {
    const target = getPlayer(room, mafiaTargetId);
    if (target && target.alive) {
      if (target.role === 'grandma') {
        const aliveMafia = room.players.filter((p) => p.alive && isMafiaTeam(p.role));
        const nonGodfather = aliveMafia.filter((p) => p.role !== 'godfather');
        const pool = nonGodfather.length ? nonGodfather : aliveMafia;
        if (pool.length) {
          const doomed = pool[Math.floor(Math.random() * pool.length)];
          deadIds.add(doomed.id);
        }
        if (protectedId !== target.id) {
          deadIds.add(target.id);
        }
      } else {
        if (protectedId !== target.id) {
          deadIds.add(target.id);
        }
      }
    }
  }

  // تطبيق طلقة القنّاص (بدون تفعيل قاعدة الجدة لأن القاعدة لهجوم المافيا فقط)
  if (sniperTargetId && protectedId !== sniperTargetId) {
    deadIds.add(sniperTargetId);
  }

  // تسجيل الوفيات
  const deadNames = [];
  for (const id of deadIds) {
    const p = getPlayer(room, id);
    if (p && p.alive) {
      p.alive = false;
      deadNames.push(p.name);
    }
  }
  const shuffledDeadNames = shuffle(deadNames);

  // بناء الإعلان العام (بدون كشف الأدوار أو نجاة الجدة)
  let summaryText = '';
  if (shuffledDeadNames.length === 0) {
    summaryText = 'أشرقت الشمس بسلام — لم يُقتل أحد الليلة الماضية!';
  } else if (shuffledDeadNames.length === 1) {
    summaryText = `أشرقت الشمس على خبر صادم — تم إقصاء: ${shuffledDeadNames[0]}.`;
  } else {
    summaryText = `أشرقت الشمس على ليلة دامية — تم إقصاء كل من: ${shuffledDeadNames.join('، ')}.`;
  }

  if (silencedPlayer && silencedPlayer.alive) {
    summaryText += ` (تنبيه: ${silencedPlayer.name} مُسكَت اليوم ولا يحق له التصويت).`;
  }

  room.events.unshift({
    day: room.dayNumber,
    type: shuffledDeadNames.length ? 'death' : 'safe',
    text: summaryText
  });

  const winner = checkWinner(room);
  if (winner) {
    finishGame(room, winner);
    return;
  }

  room.phase = 'day';
  broadcastRoom(room);
}

function startVoting(room) {
  if (room.phase !== 'day') return;
  clearAutoAdvance(room);
  room.phase = 'voting';
  room.dayVotes = {};
  room.events.unshift({
    day: room.dayNumber,
    type: 'phase',
    text: `بدأ التصويت النهاري لليوم ${room.dayNumber} — اختر المشتبه به من هاتفك.`
  });
  broadcastRoom(room);
}

function resolveVoting(room) {
  if (room.phase !== 'voting') return;
  clearAutoAdvance(room);

  const tally = {};
  for (const [voterId, targetId] of Object.entries(room.dayVotes)) {
    const voter = getPlayer(room, voterId);
    if (!voter || !voter.alive || voter.silencedToday) continue;
    if (targetId !== 'skip') {
      const target = getPlayer(room, targetId);
      if (!target || !target.alive) continue;
    }
    tally[targetId] = (tally[targetId] || 0) + 1;
  }

  const entries = Object.entries(tally);
  if (!entries.length) {
    room.events.unshift({
      day: room.dayNumber,
      type: 'safe',
      text: 'لم يُدلِ أحد بصوته — لم يُطرد أحد اليوم.'
    });
  } else {
    const max = Math.max(...entries.map(([, c]) => c));
    const top = entries.filter(([, c]) => c === max).map(([id]) => id);
    if (top.length > 1 || top[0] === 'skip') {
      room.events.unshift({
        day: room.dayNumber,
        type: 'safe',
        text: 'انتهى التصويت بالتعادل أو بالتخطي — لم يُطرد أحد اليوم.'
      });
    } else {
      const eliminated = getPlayer(room, top[0]);
      if (eliminated) {
        eliminated.alive = false;
        room.events.unshift({
          day: room.dayNumber,
          type: 'vote_out',
          text: `قررت المدينة طرد ${eliminated.name} بأغلبية الأصوات (${max} صوت).`
        });
      }
    }
  }

  const winner = checkWinner(room);
  if (winner) {
    finishGame(room, winner);
    return;
  }

  startNight(room);
}

function finishGame(room, winner) {
  clearAutoAdvance(room);
  room.phase = 'ended';
  room.winner = winner;
  room.events.unshift({
    day: room.dayNumber,
    type: 'end',
    text: winner.reason
  });
  broadcastRoom(room);
}

function buildHostState(room) {
  const voteCounts = room.phase === 'voting' ? computeVoteCounts(room) : {};
  const isEnded = room.phase === 'ended';
  return {
    code: room.code,
    gameId: room.gameId,
    lanIps: getLanIps(),
    activeIp: room.activeIp,
    joinUrl: room.joinUrl,
    qrDataUrl: room.qrDataUrl,
    isPublicUrl: Boolean(room.isPublicUrl),
    phase: room.phase,
    dayNumber: room.dayNumber,
    settings: room.settings,
    progress: getProgress(room),
    events: room.events.slice(0, 12),
    winner: room.winner,
    roleSummary: getRoleSummary(room),
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      alive: p.alive,
      silencedToday: p.silencedToday,
      connected: p.connected,
      voteCount: voteCounts[p.id] || 0,
      role: isEnded && p.role ? { key: p.role, ...ROLES[p.role] } : null
    }))
  };
}

function buildPlayerState(room, player) {
  const voteCounts = room.phase === 'voting' ? computeVoteCounts(room) : {};
  const isEnded = room.phase === 'ended';
  const teammates = (player.role && isMafiaTeam(player.role))
    ? room.players
        .filter((p) => p.id !== player.id && isMafiaTeam(p.role))
        .map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, alive: p.alive, roleName: ROLES[p.role].name }))
    : [];

  return {
    code: room.code,
    gameId: room.gameId,
    phase: room.phase,
    dayNumber: room.dayNumber,
    winner: room.winner,
    events: room.events.slice(0, 6),
    me: {
      id: player.id,
      name: player.name,
      avatar: player.avatar,
      alive: player.alive,
      silencedToday: player.silencedToday,
      role: player.role ? { key: player.role, ...ROLES[player.role] } : null,
      lastProtectedId: player.lastProtectedId,
      sniperAmmo: player.sniperAmmo
    },
    teammates,
    hasActedNight: Boolean(room.nightActions.submitted[player.id]),
    myDayVote: room.dayVotes[player.id] || null,
    detectiveReport: room.lastDetectiveReport[player.id] || null,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      alive: p.alive,
      silencedToday: p.silencedToday,
      isMafiaMate: Boolean(player.role && isMafiaTeam(player.role) && isMafiaTeam(p.role)),
      voteCount: voteCounts[p.id] || 0,
      role: isEnded && p.role ? { key: p.role, ...ROLES[p.role] } : null
    }))
  };
}

function broadcastRoom(room) {
  if (room.hostSocketId) {
    io.to(room.hostSocketId).emit('host:state', buildHostState(room));
  }
  for (const p of room.players) {
    if (p.socketId) {
      io.to(p.socketId).emit('player:state', buildPlayerState(room, p));
    }
  }
}

// ===== أحداث Socket.io =====
io.on('connection', (socket) => {
  socket.on('host:create', async (payload, ack) => {
    if (typeof payload === 'function') {
      ack = payload;
      payload = {};
    }
    let code = generateRoomCode();
    while (rooms.has(code)) code = generateRoomCode();

    const room = {
      code,
      gameId: 0,
      hostSocketId: socket.id,
      hostOrigin: (payload && payload.origin) || socket.handshake.headers.origin || '',
      activeIp: getLanIps()[0],
      joinUrl: '',
      qrDataUrl: '',
      isPublicUrl: false,
      phase: 'lobby',
      dayNumber: 0,
      players: [],
      settings: {
        enableGodfather: true,
        enableSilencer: true,
        enableSniper: true,
        enableGrandma: true
      },
      nightActions: { mafiaVotes: {}, doctorTarget: null, detectiveTarget: null, detectiveResultSent: false, silencerTarget: null, sniperTarget: null, submitted: {} },
      dayVotes: {},
      lastDetectiveReport: {},
      autoAdvanceHandle: null,
      events: [],
      winner: null
    };
    await refreshQr(room);
    rooms.set(code, room);
    socket.emit('host:state', buildHostState(room));
    if (typeof ack === 'function') ack({ ok: true, code });
  });

  socket.on('host:reconnect', async (payload, ack) => {
    const code = payload && payload.code;
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) {
      if (typeof ack === 'function') ack({ ok: false });
      return;
    }
    room.hostSocketId = socket.id;
    const nextOrigin = (payload && payload.origin) || socket.handshake.headers.origin || '';
    if (nextOrigin) room.hostOrigin = nextOrigin;
    await refreshQr(room);
    socket.emit('host:state', buildHostState(room));
    if (typeof ack === 'function') ack({ ok: true, code: room.code });
  });

  socket.on('host:setIp', async ({ code, ip }) => {
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id) return;
    const valid = getLanIps();
    if (!valid.includes(ip)) return;
    room.activeIp = ip;
    room.hostOrigin = '';
    await refreshQr(room);
    socket.emit('host:state', buildHostState(room));
  });

  socket.on('host:updateSettings', ({ code, settings }) => {
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id || room.phase !== 'lobby') return;
    room.settings = {
      enableGodfather: Boolean(settings.enableGodfather),
      enableSilencer: Boolean(settings.enableSilencer),
      enableSniper: Boolean(settings.enableSniper),
      enableGrandma: Boolean(settings.enableGrandma)
    };
    broadcastRoom(room);
  });

  socket.on('host:startGame', ({ code }, ack) => {
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.players.length < 4) {
      if (typeof ack === 'function') ack({ ok: false, error: 'يلزم انضمام 4 لاعبين على الأقل لبدء اللعبة (الموصى به 5 أو أكثر).' });
      return;
    }
    room.gameId += 1;
    room.dayNumber = 0;
    room.winner = null;
    room.events = [];
    room.lastDetectiveReport = {};
    assignRoles(room);
    startNight(room);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('host:advancePhase', ({ code }) => {
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase === 'night') resolveNight(room);
    else if (room.phase === 'day') startVoting(room);
    else if (room.phase === 'voting') resolveVoting(room);
  });

  socket.on('host:kickPlayer', ({ code, playerId }) => {
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase === 'lobby') {
      const target = getPlayer(room, playerId);
      if (target && target.socketId) {
        io.to(target.socketId).emit('room:error', { message: 'تم إخراجك من الغرفة بواسطة المُضيف.' });
      }
      room.players = room.players.filter((p) => p.id !== playerId);
    } else {
      const target = getPlayer(room, playerId);
      if (target) {
        target.alive = false;
        room.events.unshift({ day: room.dayNumber, type: 'death', text: `خرج اللاعب ${target.name} من اللعبة.` });
        const winner = checkWinner(room);
        if (winner) { finishGame(room, winner); return; }
      }
    }
    broadcastRoom(room);

    if (room.phase === 'night') {
      const { done, total } = getProgress(room);
      if (total > 0 && done >= total) {
        scheduleAutoAdvance(room, 'night', () => resolveNight(room));
      }
    } else if (room.phase === 'voting') {
      const { done, total } = getProgress(room);
      if (total > 0 && done >= total) {
        scheduleAutoAdvance(room, 'voting', () => resolveVoting(room));
      }
    }
  });

  socket.on('host:newGame', ({ code }) => {
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id) return;
    clearAutoAdvance(room);
    room.phase = 'lobby';
    room.dayNumber = 0;
    room.winner = null;
    room.events = [];
    room.dayVotes = {};
    room.lastDetectiveReport = {};
    resetNightActions(room);
    room.players.forEach((p) => {
      p.role = null;
      p.alive = true;
      p.silencedToday = false;
      p.lastProtectedId = null;
      p.sniperAmmo = 0;
    });
    broadcastRoom(room);
  });

  socket.on('player:join', ({ code, name, avatar, playerId }, ack) => {
    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanName = String(name || '').trim().slice(0, 18);
    const room = rooms.get(cleanCode);
    if (!room) return ack?.({ ok: false, error: 'رمز الغرفة غير صحيح أو غير موجود.' });
    if (!cleanName) return ack?.({ ok: false, error: 'اكتب اسمك أولاً.' });

    if (playerId) {
      const existing = getPlayer(room, playerId);
      if (existing) {
        existing.socketId = socket.id;
        existing.connected = true;
        socket.emit('player:state', buildPlayerState(room, existing));
        broadcastRoom(room);
        return ack?.({ ok: true, code: room.code, playerId: existing.id });
      }
    }

    if (room.phase !== 'lobby') {
      return ack?.({ ok: false, error: 'اللعبة بدأت بالفعل! انتظر الجولة القادمة.' });
    }
    if (room.players.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())) {
      return ack?.({ ok: false, error: 'هذا الاسم مستخدم في الغرفة، اختر اسماً آخر.' });
    }

    const newPlayer = {
      id: crypto.randomUUID(),
      socketId: socket.id,
      name: cleanName,
      avatar: avatar || '🕶️',
      role: null,
      alive: true,
      silencedToday: false,
      lastProtectedId: null,
      sniperAmmo: 0,
      connected: true
    };
    room.players.push(newPlayer);
    broadcastRoom(room);
    ack?.({ ok: true, code: room.code, playerId: newPlayer.id });
  });

  socket.on('player:reconnect', ({ code, playerId }, ack) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return ack?.({ ok: false });
    const player = getPlayer(room, playerId);
    if (!player) return ack?.({ ok: false });
    player.socketId = socket.id;
    player.connected = true;
    broadcastRoom(room);
    ack?.({ ok: true, code: room.code, playerId: player.id });
  });

  socket.on('player:nightAction', ({ code, playerId, targetId }, ack) => {
    const room = rooms.get(code);
    if (!room || room.phase !== 'night') return ack?.({ ok: false, error: 'انتهى وقت الليل.' });
    const player = getPlayer(room, playerId);
    if (!player || player.socketId !== socket.id || !player.alive) return ack?.({ ok: false, error: 'غير مسموح.' });
    if (room.nightActions.submitted[player.id]) return ack?.({ ok: false, error: 'تم تسجيل قرارك بالفعل.' });

    if (player.role === 'mafia' || player.role === 'godfather') {
      const target = getPlayer(room, targetId);
      if (!target || !target.alive || isMafiaTeam(target.role)) {
        return ack?.({ ok: false, error: 'اختر هدفاً صحيحاً من خارج فريق المافيا.' });
      }
      room.nightActions.mafiaVotes[player.id] = targetId;
    } else if (player.role === 'silencer') {
      const target = getPlayer(room, targetId);
      if (!target || !target.alive || target.id === player.id) {
        return ack?.({ ok: false, error: 'اختر لاعباً لإسكاته.' });
      }
      room.nightActions.silencerTarget = targetId;
    } else if (player.role === 'doctor') {
      const target = getPlayer(room, targetId);
      if (!target || !target.alive || target.id === player.lastProtectedId) {
        return ack?.({ ok: false, error: 'لا يمكنك حماية نفس اللاعب ليلتين متتاليتين.' });
      }
      room.nightActions.doctorTarget = targetId;
    } else if (player.role === 'detective') {
      const target = getPlayer(room, targetId);
      if (!target || !target.alive || target.id === player.id) {
        return ack?.({ ok: false, error: 'اختر لاعباً لفحصه.' });
      }
      room.nightActions.detectiveTarget = targetId;
      const isMafia = target.role === 'mafia' || target.role === 'silencer';
      room.lastDetectiveReport[player.id] = {
        targetName: target.name,
        isMafia,
        day: room.dayNumber
      };
      room.nightActions.detectiveResultSent = true;
    } else if (player.role === 'sniper') {
      if (player.sniperAmmo > 0 && targetId !== 'skip') {
        const target = getPlayer(room, targetId);
        if (!target || !target.alive || target.id === player.id) {
          return ack?.({ ok: false, error: 'اختر لاعباً لإطلاق النار أو اضغط تخطي.' });
        }
        room.nightActions.sniperTarget = targetId;
      } else {
        room.nightActions.sniperTarget = 'skip';
      }
    }
    room.nightActions.submitted[player.id] = true;
    broadcastRoom(room);
    ack?.({ ok: true });

    const { done, total } = getProgress(room);
    if (total > 0 && done >= total) {
      scheduleAutoAdvance(room, 'night', () => resolveNight(room));
    }
  });

  socket.on('player:vote', ({ code, playerId, targetId }, ack) => {
    const room = rooms.get(code);
    if (!room || room.phase !== 'voting') return ack?.({ ok: false, error: 'التصويت غير متاح حالياً.' });
    const player = getPlayer(room, playerId);
    if (!player || player.socketId !== socket.id || !player.alive) return ack?.({ ok: false, error: 'غير مسموح.' });
    if (player.silencedToday) return ack?.({ ok: false, error: 'أنت مُسكَت اليوم ولا يمكنك التصويت.' });
    if (room.dayVotes[player.id]) return ack?.({ ok: false, error: 'لقد قمت بالتصويت بالفعل.' });

    if (targetId !== 'skip') {
      const target = getPlayer(room, targetId);
      if (!target || !target.alive) return ack?.({ ok: false, error: 'اختر لاعباً حياً.' });
    }

    room.dayVotes[player.id] = targetId;
    broadcastRoom(room);
    ack?.({ ok: true });

    const { done, total } = getProgress(room);
    if (total > 0 && done >= total) {
      scheduleAutoAdvance(room, 'voting', () => resolveVoting(room));
    }
  });

  socket.on('disconnect', () => {
    for (const room of rooms.values()) {
      for (const p of room.players) {
        if (p.socketId === socket.id) {
          p.connected = false;
          p.socketId = null;
          broadcastRoom(room);
          return;
        }
      }
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIps();
  console.log('\n========================================');
  console.log('   سيرفر لعبة المافيا يعمل الآن! (بدون مؤقت)');
  console.log(`   الشاشة الرئيسية: http://localhost:${PORT}/host.html`);
  ips.forEach((ip) => {
    console.log(`   رابط الهواتف (واي فاي): http://${ip}:${PORT}/player.html`);
  });
  console.log('========================================\n');
});
