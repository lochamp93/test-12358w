// Chat des maisons : overlay
// Réglages : settings/settings.json (valeurs par défaut) et paramètres de l'URL.
// Maisons des viewers : variable Streamer.bot « maisons », gérée par l'action « Maisons | Gérer ».

const chatEl = document.getElementById('chat');
let ws = null;
let link = null, linkKey = '';
let state = null;
let lastSortN = null;         // dernière arrivée déjà connue
const redeemed = [];          // rachats récents : leur texte ne s'affiche pas comme un message

///////////////
// AFFICHAGE //
///////////////

const PARCHMENT = '#e4d2a3', LEATHER = '#38211a', DARK = '#26262a'; // fonds de référence pour la lisibilité

function ApplySettings() {
	const s = ws.values;
	chatEl.className = s.theme;
	const set = (k, v) => chatEl.style.setProperty(k, v);
	const font = String(s.font || '').trim().replace(/["']/g, '');
	set('--font', font ? `"${font}"` : 'var(--theme-font)');
	set('--size', `${s.fontSize}px`);
	set('--crest', `${s.crestSize}px`);
	set('--bg-opacity', ws.isActive('bgOpacity') ? s.bgOpacity / 100 : 1);
	set('--anim', `${s.animDuration}ms`);
	if (ws.isActive('messageColor')) set('--ink', s.messageColor); else chatEl.style.removeProperty('--ink');
	chatEl.querySelectorAll('.msg').forEach(Decorate);
	Trim();
}

function HouseColors(house) {
	const [main, second] = Maisons.colorsFrom(ws.values)[house];
	const bg = { parchemin: PARCHMENT, grimoire: LEATHER }[ws.values.theme] || DARK;
	return { name: Maisons.readable(main, bg, bg === DARK ? 5.5 : 4.5), pill: main, pillText: Maisons.readable(second, main, 4.5) };
}

// Couleurs, blason, badges et avatar d'un message (refait quand un réglage ou une maison change)
function Decorate(el) {
	const msg = el._msg;
	const house = msg.house !== undefined ? msg.house : Maisons.houseOf(state, msg.userId, msg.login);
	if (house) {
		const c = HouseColors(house);
		el.dataset.house = house;
		el.style.setProperty('--name', c.name);
		el.style.setProperty('--pill', c.pill);
		el.style.setProperty('--pill-text', c.pillText);
	} else {
		delete el.dataset.house;
		['--name', '--pill', '--pill-text'].forEach(k => el.style.removeProperty(k));
	}
	const icons = el.querySelector('.icons');
	if (!icons) return; // annonce d'arrivée
	const s = ws.values;
	const key = [house, s.showAvatar, s.showCrest, s.showBadges].join();
	if (icons.dataset.key === key) return;
	icons.dataset.key = key;
	icons.innerHTML = '';
	const add = (src, cls) => {
		const img = document.createElement('img');
		img.className = cls;
		img.alt = '';
		img.onerror = () => img.remove();
		img.onload = Trim;
		if (src) img.src = src;
		icons.appendChild(img);
		return img;
	};
	if (s.showAvatar && msg.login) {
		const img = add('', 'avatar');
		Avatar(msg.login).then(url => { if (url) img.src = url; else img.remove(); });
	}
	if (s.showCrest && house) add(Maisons.crest(house), 'crest');
	if (s.showBadges) (msg.badges || []).forEach(u => add(u, 'badge'));
}

function Push(el, animated) {
	const s = ws.values;
	if (animated && s.animIn !== 'none') {
		el.classList.add('in-' + s.animIn);
		el.addEventListener('animationend', () => el.classList.remove('in-' + s.animIn), { once: true });
	}
	chatEl.appendChild(el);
	Trim();
	if (s.hideAfter > 0 && !el._msg.demo) setTimeout(() => Remove(el), s.hideAfter * 1000);
}

function AddMessage(msg, animated = true) {
	const el = document.createElement('div');
	el.className = 'msg';
	el._msg = msg;
	el.innerHTML = `<div class="bg"></div><span class="head"><span class="icons"></span><span class="who">${Escape(msg.name)}</span></span> <span class="text">${MessageHTML(msg)}</span>`;
	el.querySelectorAll('.emote').forEach(img => { img.onload = Trim; img.onerror = () => img.replaceWith(img.alt); });
	Decorate(el);
	Push(el, animated);
}

function AddSort(name, house, demo) {
	const el = document.createElement('div');
	el.className = 'msg sort';
	el._msg = { house, demo };
	el.innerHTML = `<div class="bg"></div><img class="crest" alt="" src="${Maisons.crest(house)}"><span><b>${Escape(name)}</b> rejoint <b>${Maisons.NAMES[house]}</b></span>`;
	Decorate(el);
	Push(el, true);
}

function Remove(el) {
	el.classList.add('out');
	setTimeout(() => el.remove(), 400);
}

// Messages entièrement sortis par le haut
function Trim() {
	while (chatEl.children.length > 1 && chatEl.firstElementChild.getBoundingClientRect().bottom < 0) chatEl.firstElementChild.remove();
}

const RemoveWhere = (test) => Array.from(chatEl.children).filter(el => !el._msg.demo && test(el._msg)).forEach(Remove);

//////////////////
// STREAMER.BOT //
//////////////////

function OnChat(msg) {
	const s = ws.values;
	const text = msg.text.trim();
	if (!text && !msg.parts.length) return;
	if (s.excludeCommands && text.startsWith('!')) return;
	if (s.ignoreChatters.toLowerCase().split(',').map(x => x.trim()).includes(msg.login)) return;
	// Texte du rachat « Choixpeau » : arrivé avant ou après l'événement de récompense
	const i = redeemed.findIndex(r => r.login === msg.login && r.input === text && Date.now() - r.at < 8000);
	if (i >= 0) { redeemed.splice(i, 1); return; }
	msg.at = Date.now();
	if (ws.demo) ClearDemo(); // aperçu : le vrai chat remplace les exemples
	AddMessage(msg);
}

function OnReward(r) {
	const shown = Array.from(chatEl.children).reverse().find(el => el._msg.login === r.login && String(el._msg.text).trim() === r.input && Date.now() - el._msg.at < 8000);
	if (shown) shown.remove();
	else redeemed.push({ login: r.login, input: r.input, at: Date.now() });
	while (redeemed.length > 30) redeemed.shift();
}

function OnState(next) {
	state = next;
	chatEl.querySelectorAll('.msg').forEach(Decorate); // les messages affichés prennent la nouvelle maison
	const last = state.lastSort;
	const n = last ? Number(last.n) || 0 : 0;
	if (lastSortN !== null && n > lastSortN && ws.values.showSort && Maisons.NAMES[last.house]) AddSort(last.name, last.house);
	lastSortN = n;
	DiscordList.sync();
}

function PublicConfig() {
	const s = ws.values;
	return { rewardName: s.rewardName.trim(), refund: s.refund, random: s.random, reply: s.reply, houseCommand: s.houseCommand.trim(), colors: Maisons.colorsFrom(s) };
}

function Connect() {
	const { address, port } = ws.values;
	const key = `${address}:${port}`;
	if (link && key === linkKey) { link.publish(); DiscordList.sync(); return; } // pas de reconnexion inutile
	if (link) link.close();
	linkKey = key;
	link = Maisons.connect({
		host: address, port, passive: ws.demo, getAction: () => ws.values.actionName, publish: PublicConfig,
		onState: OnState, onChat: OnChat, onReward: OnReward,
		on: {
			'Twitch.ChatMessageDeleted': d => { const id = String(d.messageId || d.targetMessageId || ''); if (id) RemoveWhere(m => m.id === id); },
			'Twitch.UserBanned': RemoveUser,
			'Twitch.UserTimedOut': RemoveUser,
			'Twitch.ChatCleared': () => RemoveWhere(() => true)
		}
	});
}

function RemoveUser(d) {
	const u = d.targetUser || d.target_user || {};
	const id = String(u.id || d.targetUserId || d.user_id || ''), login = String(u.login || d.targetUserLogin || d.user_login || '').toLowerCase();
	if (id || login) RemoveWhere(m => (id && m.userId === id) || (login && m.login === login));
}

//////////////////////////////////////////
// APERÇU : boutons de la page de réglages //
//////////////////////////////////////////

const DemoMessage = (d) => Object.assign({ demo: true, login: '', userId: '', parts: [], badges: [] }, d);
function ClearDemo() { Array.from(chatEl.children).filter(el => el._msg.demo).forEach(el => el.remove()); }
let demoSort = 0;
window.PreviewHouses = () => DEMO.forEach((d, i) => setTimeout(() => AddMessage(DemoMessage(d)), i * 250));
window.PreviewMuggle = () => AddMessage(DemoMessage(DEMO_MUGGLE));
window.PreviewLong = () => AddMessage(DemoMessage(DEMO_LONG));
window.PreviewSort = () => { const d = DEMO[demoSort++ % DEMO.length]; AddSort(d.name, d.house, true); };

///////////////
// DÉMARRAGE //
///////////////

(async function Init() {
	try {
		ws = await WidgetSettings.load('settings/settings.json', () => { ApplySettings(); Connect(); });
	} catch (e) {
		console.error('[Chat des maisons] Réglages illisibles :', e);
		return;
	}
	ApplySettings();
	if (ws.demo) [...DEMO, DEMO_MUGGLE].forEach(d => AddMessage(DemoMessage(d), false));
	window.addEventListener('resize', Trim);
	Connect();
})();
