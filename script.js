const drawBtn = document.getElementById("drawBtn");
const quickBtn = document.getElementById("quickBtn");
const resetBtn = document.getElementById("resetBtn");
const statusText = document.getElementById("statusText");
const drawCount = document.getElementById("drawCount");
const bonusBall = document.getElementById("bonusBall");
const ballsGrid = document.getElementById("ballsGrid");
const historyList = document.getElementById("historyList");
const officialStatus = document.getElementById("officialStatus");
const officialList = document.getElementById("officialList");
const roundSearch = document.getElementById("roundSearch");
const loadRoundButtons = [
  document.getElementById("loadRoundBtn"),
  document.getElementById("loadRoundBtnMobile"),
].filter(Boolean);
const trackEvent = (name, params = {}) => {
  if (typeof window.gtag === "function") {
    window.gtag("event", name, params);
  }
};
const SUPABASE_CONFIG = window.SUPABASE_CONFIG ?? {};
const SUPABASE_URL = String(SUPABASE_CONFIG.url || "").replace(/\/$/, "");
const SUPABASE_KEY = String(SUPABASE_CONFIG.anonKey || "");
const SUPABASE_TABLE = String(SUPABASE_CONFIG.table || "lotto_draws");

const TOTAL_BALLS = 45;
const WINNING_COUNT = 6;
const BALL_COLORS = ["red", "orange", "yellow", "green", "blue", "purple"];
const OFFICIAL_LIST_COUNT = 12;

let drawTotal = 0;
let drawTimer = null;
let history = [];

function isSupabaseConfigured() {
  return (
    SUPABASE_URL &&
    SUPABASE_KEY &&
    !SUPABASE_URL.includes("YOUR_PROJECT_ID") &&
    !SUPABASE_KEY.includes("YOUR_SUPABASE")
  );
}

function supabaseHeaders(extra = {}) {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    ...extra,
  };
}

function normalizeHistoryRow(row) {
  return {
    picks: Array.isArray(row.picks) ? row.picks : [],
    bonus: row.bonus,
    time: new Date(row.created_at || Date.now()).toLocaleTimeString("ko-KR", {
      hour: "2-digit",
      minute: "2-digit",
    }),
    source: "supabase",
  };
}

function buildPool() {
  return Array.from({ length: TOTAL_BALLS }, (_, index) => index + 1);
}

function ballClass(number) {
  return `is-${BALL_COLORS[(number - 1) % BALL_COLORS.length]}`;
}

function miniClass(number) {
  return BALL_COLORS[(number - 1) % BALL_COLORS.length];
}

function pickNumbers() {
  const pool = buildPool();
  const picks = [];

  while (picks.length < WINNING_COUNT) {
    const index = Math.floor(Math.random() * pool.length);
    picks.push(pool.splice(index, 1)[0]);
  }

  picks.sort((a, b) => a - b);
  const bonus = pool[Math.floor(Math.random() * pool.length)];

  return { picks, bonus };
}

function renderPlaceholders() {
  ballsGrid.innerHTML = "";

  for (let i = 0; i < WINNING_COUNT; i += 1) {
    const placeholder = document.createElement("div");
    placeholder.className = "ball empty";
    placeholder.textContent = "?";
    ballsGrid.appendChild(placeholder);
  }
}

function revealMainBall(index, number) {
  const ball = ballsGrid.children[index];
  if (!ball) {
    return;
  }

  ball.className = `ball ${ballClass(number)}`;
  ball.textContent = number;
  requestAnimationFrame(() => {
    ball.classList.add("pop");
  });
}

function renderHistory() {
  historyList.innerHTML = "";

  history.forEach((entry, index) => {
    const item = document.createElement("li");
    item.className = "history-item";

    const meta = document.createElement("div");
    meta.className = "history-meta";

    const round = document.createElement("strong");
    round.className = "history-round";
    round.textContent = `#${history.length - index} 추첨`;

    const time = document.createElement("span");
    time.className = "history-time";
    time.textContent = entry.time;

    meta.append(round, time);

    const balls = document.createElement("div");
    balls.className = "history-balls";

    [...entry.picks, entry.bonus].forEach((number, numberIndex) => {
      const mini = document.createElement("span");
      mini.className = `mini-ball ${miniClass(number)}`;
      mini.textContent = number;

      if (numberIndex === WINNING_COUNT) {
        mini.style.outline = "2px solid rgba(255,255,255,0.3)";
      }

      if (miniClass(number) === "yellow") {
        mini.classList.add("yellow");
      }

      balls.appendChild(mini);
    });

    item.append(meta, balls);
    historyList.appendChild(item);
  });
}

async function loadDrawHistoryFromSupabase() {
  if (!isSupabaseConfigured()) {
    return false;
  }

  const url = `${SUPABASE_URL}/rest/v1/${encodeURIComponent(SUPABASE_TABLE)}?select=picks,bonus,created_at&order=created_at.desc&limit=6`;
  const response = await fetch(url, {
    headers: supabaseHeaders(),
  });

  if (!response.ok) {
    throw new Error(`Supabase load failed: ${response.status}`);
  }

  const rows = await response.json();
  history = rows.map(normalizeHistoryRow);
  drawTotal = history.length;
  drawCount.textContent = String(drawTotal);
  renderHistory();
  return true;
}

async function saveDrawToSupabase(entry) {
  if (!isSupabaseConfigured()) {
    return false;
  }

  const url = `${SUPABASE_URL}/rest/v1/${encodeURIComponent(SUPABASE_TABLE)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: supabaseHeaders({
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    }),
    body: JSON.stringify({
      picks: entry.picks,
      bonus: entry.bonus,
      draw_mode: entry.mode,
    }),
  });

  if (!response.ok) {
    throw new Error(`Supabase insert failed: ${response.status}`);
  }

  return true;
}

async function refreshHistoryAfterSave() {
  try {
    await loadDrawHistoryFromSupabase();
  } catch {
    // 저장은 되었지만 재조회가 실패한 경우에는 현재 화면 상태를 유지합니다.
  }
}

function setBusy(isBusy, message) {
  drawBtn.disabled = isBusy;
  quickBtn.disabled = isBusy;
  resetBtn.disabled = isBusy;
  statusText.textContent = message;
}

function clearPendingDraw() {
  if (drawTimer) {
    clearTimeout(drawTimer);
    drawTimer = null;
  }
}

function runDraw(delay) {
  clearPendingDraw();
  setBusy(true, "추첨 중...");

  const { picks, bonus } = pickNumbers();
  let step = 0;

  renderPlaceholders();
  bonusBall.textContent = "?";
  bonusBall.className = "";

  const revealNext = () => {
    if (step < WINNING_COUNT) {
      revealMainBall(step, picks[step]);
      step += 1;
      drawTimer = setTimeout(revealNext, delay);
      return;
    }

    bonusBall.textContent = bonus;
    bonusBall.className = ballClass(bonus);
    if (miniClass(bonus) === "yellow") {
      bonusBall.style.color = "#2a1c00";
    } else {
      bonusBall.style.color = "";
    }

    const entry = {
      picks,
      bonus,
      time: new Date().toLocaleTimeString("ko-KR", {
        hour: "2-digit",
        minute: "2-digit",
      }),
      mode: delay === 140 ? "quick" : "manual",
    };

    history.unshift(entry);

    history = history.slice(0, 6);
    drawTotal += 1;
    drawCount.textContent = String(drawTotal);
    renderHistory();

    if (isSupabaseConfigured()) {
      setBusy(true, "Supabase 저장 중...");
      saveDrawToSupabase(entry)
        .then(() => {
          return refreshHistoryAfterSave();
        })
        .then(() => {
          setBusy(false, "추첨 완료 · 저장됨");
        })
        .catch(() => {
          setBusy(false, "추첨 완료 · 저장 실패");
        });
      return;
    }

    setBusy(false, "추첨 완료");
  };

  revealNext();
}

function resetAll() {
  clearPendingDraw();
  drawTotal = 0;
  history = [];
  drawCount.textContent = "0";
  bonusBall.textContent = "-";
  bonusBall.className = "";
  bonusBall.style.color = "";
  renderPlaceholders();
  historyList.innerHTML = "";
  setBusy(false, "준비 완료");
}

function formatOfficialDate(value) {
  if (!value) {
    return "날짜 정보 없음";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function createBall(number, { bonus = false } = {}) {
  const mini = document.createElement("span");
  mini.className = `mini-ball ${miniClass(number)}`;
  mini.textContent = number;

  if (miniClass(number) === "yellow") {
    mini.classList.add("yellow");
  }

  if (bonus) {
    mini.style.outline = "2px solid rgba(255,255,255,0.3)";
  }

  return mini;
}

function renderOfficialHistory(entries) {
  officialList.innerHTML = "";

  entries.forEach((entry) => {
    const item = document.createElement("li");
    item.className = "official-item";

    const row = document.createElement("div");
    row.className = "official-row";

    const heading = document.createElement("strong");
    heading.className = "official-round";
    heading.textContent = `${entry.round}회차`;

    const date = document.createElement("span");
    date.className = "official-date";
    date.textContent = formatOfficialDate(entry.date);

    row.append(heading, date);

    const balls = document.createElement("div");
    balls.className = "official-balls";

    entry.numbers.forEach((number) => {
      balls.appendChild(createBall(number));
    });

    balls.appendChild(createBall(entry.bonus, { bonus: true }));

    item.append(row, balls);
    officialList.appendChild(item);
  });
}

async function fetchOfficialRound(round) {
  const url = `https://www.dhlottery.co.kr/common.do?method=getLottoNumber&drwNo=${round}`;
  const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;

  const attempt = async (targetUrl) => {
    const response = await fetch(targetUrl, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return response.json();
  };

  let data;
  try {
    data = await attempt(url);
  } catch {
    data = await attempt(proxyUrl);
  }

  if (data.returnValue !== "success") {
    throw new Error("공식 결과를 불러오지 못했습니다.");
  }

  return {
    round: data.drwNo,
    date: data.drwNoDate,
    numbers: [
      data.drwtNo1,
      data.drwtNo2,
      data.drwtNo3,
      data.drwtNo4,
      data.drwtNo5,
      data.drwtNo6,
    ].sort((a, b) => a - b),
    bonus: data.bnusNo,
  };
}

async function findLatestRound() {
  let low = 0;
  let high = 1;

  while (true) {
    try {
      await fetchOfficialRound(high);
      low = high;
      high *= 2;

      if (high > 10000) {
        break;
      }
    } catch {
      break;
    }
  }

  if (low === 0) {
    throw new Error("최신 회차를 찾지 못했습니다.");
  }

  let left = low;
  let right = high - 1;
  let latest = low;

  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    try {
      await fetchOfficialRound(mid);
      latest = mid;
      left = mid + 1;
    } catch {
      right = mid - 1;
    }
  }

  return latest;
}

async function loadOfficialHistory(targetRound) {
  officialStatus.textContent = "공식 회차 기록을 불러오는 중입니다.";
  officialList.innerHTML = "";

  try {
    const rounds = [];

    if (typeof targetRound === "number") {
      rounds.push(targetRound);
      officialStatus.textContent = `${targetRound}회차를 불러오는 중입니다.`;
    } else {
      const latestRound = await findLatestRound();
      const start = Math.max(1, latestRound - OFFICIAL_LIST_COUNT + 1);
      for (let round = latestRound; round >= start; round -= 1) {
        rounds.push(round);
      }
      officialStatus.textContent = `최신 ${latestRound}회차부터 최근 ${rounds.length}회차를 불러오는 중입니다.`;
    }

    const entries = [];
    for (const round of rounds) {
      try {
        entries.push(await fetchOfficialRound(round));
      } catch {
        // 개별 회차 실패는 건너뛰고 다음 회차를 계속 보여줍니다.
      }
    }

    if (entries.length === 0) {
      officialStatus.textContent = "공식 회차 기록을 불러오지 못했습니다.";
      return;
    }

    renderOfficialHistory(entries);
    officialStatus.textContent = `${entries[0].round}회차부터 ${entries[entries.length - 1].round}회차까지 표시합니다.`;
  } catch (error) {
    officialStatus.textContent =
      "공식 회차 기록을 불러오지 못했습니다. 네트워크나 CORS 제한을 확인해 주세요.";
  }
}

async function bootstrap() {
  renderPlaceholders();

  try {
    const loaded = await loadDrawHistoryFromSupabase();
    if (!loaded) {
      statusText.textContent = "준비 완료";
    }
  } catch {
    statusText.textContent = "Supabase 불러오기 실패";
  }

  loadOfficialHistory();
}

drawBtn.addEventListener("click", () => {
  trackEvent("lotto_draw_click", {
    event_category: "engagement",
    event_label: "draw_button",
  });
  runDraw(500);
});
quickBtn.addEventListener("click", () => runDraw(140));
resetBtn.addEventListener("click", resetAll);

loadRoundButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const value = Number(roundSearch.value);
    if (Number.isFinite(value) && value > 0) {
        loadOfficialHistory(value);
        return;
      }

      loadOfficialHistory();
  });
});

bootstrap();
