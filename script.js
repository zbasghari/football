/*
  خط اول - فایل JavaScript
  مسابقات: ESPN public scoreboard endpoint (بدون کلید در نسخه نمایشی)
  خبرها: RSS2JSON برای تبدیل RSS به JSON؛ دسترسی سرویس ثالث ممکن است محدود یا قطع شود.
  برای محصول تجاری پایدار، بهتر است API رسمی فوتبال/خبر + بک‌اند یا proxy امن استفاده شود.
*/
const SCORE_REFRESH_MS = 60_000;
const NEWS_REFRESH_MS = 10 * 60_000;

const leagues = [
  { id: "eng.1", name: "لیگ برتر انگلیس" },
  { id: "esp.1", name: "لالیگا" },
  { id: "ger.1", name: "بوندسلیگا" },
  { id: "ita.1", name: "سری آ" },
  { id: "fra.1", name: "لوشامپیونه" }
];

let activeLeague = "all";
let cachedGames = [];
let lastScoresSuccess = null;

const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value = "") => String(value).replace(/[&<>"']/g, ch => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[ch]));

function setDateLabels() {
  const now = new Date();
  const fa = new Intl.DateTimeFormat("fa-IR", { weekday:"long", year:"numeric", month:"long", day:"numeric" });
  $("#today-label").textContent = fa.format(now);
  $("#ticker-date").textContent = now.toLocaleTimeString("fa-IR", {hour:"2-digit", minute:"2-digit"});
  $("#year").textContent = now.getFullYear();
}
setDateLabels();

$("#menu-toggle").addEventListener("click", () => $("#main-nav").classList.toggle("open"));
document.querySelectorAll(".main-nav a").forEach(a => a.addEventListener("click", () => $("#main-nav").classList.remove("open")));

$("#league-tabs").addEventListener("click", event => {
  const button = event.target.closest("button[data-league]");
  if (!button) return;
  activeLeague = button.dataset.league;
  document.querySelectorAll("#league-tabs button").forEach(b => b.classList.toggle("selected", b === button));
  renderMatches();
});

function teamLogo(team) {
  return team?.logo || team?.logos?.[0]?.href || "";
}
function statusText(competition) {
  const state = competition?.status?.type;
  if (!state) return "برنامه مسابقه";
  if (state.state === "in") return "در حال برگزاری";
  if (state.completed) return "پایان‌یافته";
  return state.detail || "برنامه مسابقه";
}
function scoreText(competitor) {
  return competitor?.score ?? "–";
}
function matchTime(event) {
  const status = event?.status?.type;
  if (status?.state === "in") {
    const clock = event.status.displayClock || "";
    const period = event.status.period ? `نیمه ${event.status.period}` : "";
    return [clock, period].filter(Boolean).join(" · ") || "زنده";
  }
  if (status?.completed) return "نتیجه نهایی";
  const date = new Date(event.date);
  if (Number.isNaN(date.getTime())) return "زمان نامشخص";
  return date.toLocaleString("fa-IR", { day:"numeric", month:"short", hour:"2-digit", minute:"2-digit" });
}
function eventCard(event) {
  const comp = event.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const home = competitors.find(t => t.homeAway === "home") || competitors[0] || {};
  const away = competitors.find(t => t.homeAway === "away") || competitors[1] || {};
  const state = comp.status?.type || event.status?.type || {};
  const isLive = state.state === "in";
  const leagueName = event.leagueName || event.season?.name || "فوتبال اروپا";
  const homeLogo = teamLogo(home);
  const awayLogo = teamLogo(away);
  const homeName = home.team?.displayName || home.team?.name || "تیم میزبان";
  const awayName = away.team?.displayName || away.team?.name || "تیم میهمان";
  const score = state.state === "pre"
    ? `<div class="score">VS</div>`
    : `<div class="score">${escapeHTML(scoreText(home))} <small>:</small> ${escapeHTML(scoreText(away))}</div>`;
  const fallbackLogo = "https://a.espncdn.com/i/teamlogos/soccer/500/default-team.png";
  return `<article class="match-card">
    <div class="match-top"><span>${escapeHTML(leagueName)}</span><span class="match-state ${isLive ? "live" : ""}">${escapeHTML(statusText(comp))}</span></div>
    <div class="teams">
      <div class="team"><img src="${escapeHTML(homeLogo || fallbackLogo)}" alt="" onerror="this.src='${fallbackLogo}'"><span>${escapeHTML(homeName)}</span></div>
      ${score}
      <div class="team"><img src="${escapeHTML(awayLogo || fallbackLogo)}" alt="" onerror="this.src='${fallbackLogo}'"><span>${escapeHTML(awayName)}</span></div>
    </div>
    <div class="match-bottom"><span>${escapeHTML(matchTime(event))}</span><span>${isLive ? "LIVE" : "MATCH CENTER"}</span></div>
  </article>`;
}

function renderMatches() {
  const filtered = activeLeague === "all" ? cachedGames : cachedGames.filter(g => g.leagueId === activeLeague);
  const grid = $("#matches-grid");
  if (!filtered.length) {
    grid.innerHTML = `<div class="loading-card">در حال حاضر مسابقه‌ای برای نمایش در این بازه پیدا نشد. کمی بعد دوباره بررسی کنید.</div>`;
    return;
  }
  grid.innerHTML = filtered.slice(0, 9).map(g => eventCard(g.event)).join("");
}

async function fetchLeague(league) {
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.id}/scoreboard?limit=10`;
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`Score feed ${response.status}`);
  const data = await response.json();
  return (data.events || []).map(event => ({ leagueId: league.id, leagueName: league.name, event }));
}

async function updateScores() {
  const grid = $("#matches-grid");
  if (!lastScoresSuccess) grid.innerHTML = `<div class="loading-card"><span class="loader"></span><p>در حال دریافت آخرین وضعیت مسابقات...</p></div>`;
  try {
    const results = await Promise.allSettled(leagues.map(fetchLeague));
    const games = results.filter(r => r.status === "fulfilled").flatMap(r => r.value);
    if (!games.length) throw new Error("No score feeds available");
    cachedGames = games.sort((a,b) => new Date(a.event.date) - new Date(b.event.date));
    lastScoresSuccess = new Date();
    renderMatches();
    $("#last-updated").textContent = `آخرین دریافت: ${lastScoresSuccess.toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit",second:"2-digit"})}`;
    $("#scores-disclaimer").textContent = "مسابقات از فید عمومی ESPN دریافت شده‌اند. پوشش لیگ‌ها و زمان به‌روزرسانی به دسترس‌پذیری منبع وابسته است.";
    const liveCount = cachedGames.filter(g => g.event.status?.type?.state === "in" || g.event.competitions?.[0]?.status?.type?.state === "in").length;
    $("#ticker-track").innerHTML = `<span>${liveCount ? `${liveCount} مسابقه در حال برگزاری است؛` : "مرکز مسابقات به‌روز شد؛"} نتایج و برنامه مسابقات منتخب اروپا را در مرکز مسابقات دنبال کنید.</span>`;
  } catch (error) {
    console.warn("Could not update scores:", error);
    if (!lastScoresSuccess) {
      grid.innerHTML = `<div class="loading-card">اتصال به منبع نتایج برقرار نشد. اتصال اینترنت را بررسی کنید یا بعداً دوباره تلاش کنید.</div>`;
      $("#last-updated").textContent = "منبع موقتاً در دسترس نیست";
    } else {
      $("#last-updated").textContent = "اتصال قطع شد؛ آخرین داده نمایش داده می‌شود";
    }
  }
}

// RSS feed proxy. A free public converter is convenient for a prototype, not a production SLA.
async function updateNews() {
  const status = $("#news-feed-status");
  const list = $("#external-news-list");
  const rss = "https://feeds.bbci.co.uk/sport/football/rss.xml";
  const url = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rss)}`;
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`News feed ${response.status}`);
    const data = await response.json();
    if (data.status !== "ok" || !Array.isArray(data.items)) throw new Error("Invalid RSS response");
    const items = data.items.slice(0, 6);
    list.innerHTML = items.map((item, index) => {
      const date = item.pubDate ? new Date(item.pubDate).toLocaleDateString("fa-IR") : "تازه";
      return `<a class="external-news-item" href="${escapeHTML(item.link)}" target="_blank" rel="noopener noreferrer">
        <span class="feed-index">${String(index+1).padStart(2,"0")}</span>
        <div><h4>${escapeHTML(item.title || "خبر فوتبال")}</h4><p>BBC Sport · ${date} · مشاهده منبع اصلی ↗</p></div>
      </a>`;
    }).join("");
    status.textContent = `به‌روزرسانی: ${new Date().toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"})}`;
  } catch (error) {
    console.warn("Could not update news:", error);
    status.textContent = "فید خبری موقتاً در دسترس نیست";
    list.innerHTML = `<div class="feed-placeholder">دریافت خودکار خبرها از منبع RSS ممکن نشد. برای انتشار پایدار، منبع خبری دارای API و مجوز بازنشر تصویر/محتوا تنظیم شود.</div>`;
  }
}

updateScores();
updateNews();
setInterval(updateScores, SCORE_REFRESH_MS);
setInterval(updateNews, NEWS_REFRESH_MS);
setInterval(setDateLabels, 60_000);
