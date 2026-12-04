// Op commerciale : dock OBS
// Choisir l'opération, lancer ou arrêter son segment, afficher la carte promo, cocher les points
// du brief, annoncer dans le chat, publier sur Discord ou envoyer le brief à la régie.
// L'état vit dans la variable Streamer.bot « opCommerciale » (action « Op commerciale | Gérer ») ;
// la liste des opérations y est publiée par l'overlay d'OBS.
// Lien unique : aucun réglage ici (adresse et port modifiables par l'URL, ?port=8081).

const $ = (id) => document.getElementById(id);

let ws = null;
let sbClient = null, sbHost = null, sbPort = null;
let connected = false;
let actionFound = false;
let state = null;            // contenu de la variable Streamer.bot
let demo = false;            // ?demo=true : fonctionnement local, sans Streamer.bot
let selectedId = null;
let lastRequest = null;      // dernière demande Discord suivie { n, status }
let requestTimer = null;

const CONNECTION_KEY = 'op-commerciale-dock-connection';

// Symboles absents de la série fournie (stop, cercle coché) : dessinés ici
const ICON_STOP = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="3"/></svg>';
const TICK_ON = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="var(--ui-accent)"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const TICK_OFF = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.25" fill="none" stroke="var(--ui-text-tertiary)" stroke-width="1.5"/></svg>';

function DefaultState() {
	return { version: 1, updated: 0, config: { ops: [] }, segment: null, done: {}, checks: {}, request: { n: 0 } };
}

///////////////
// OUTILS UI //
///////////////

function Toast(text) {
	const t = $('toast');
	t.textContent = text;
	t.classList.add('show');
	clearTimeout(Toast.t);
	Toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

function Duration(ms) {
	const total = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
	const pad = (v) => String(v).padStart(2, '0');
	return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function Div(className, text) {
	const el = document.createElement('div');
	if (className) el.className = className;
	if (text !== undefined) el.textContent = text;
	return el;
}

function LogoEl(op) {
	const el = document.createElement('span');
	el.className = 'op-logo';
	el.style.background = op.color || '#0A84FF';
	el.textContent = OpcInitial(op.name);
	if (/^https:/i.test(op.logo || '')) {
		const img = document.createElement('img');
		img.alt = '';
		img.onload = () => { el.textContent = ''; el.appendChild(img); };
		img.src = op.logo;
	}
	return el;
}

function Cfg() { return (state && state.config) || { ops: [] }; }
function Ops() { return Cfg().ops || []; }
function Segment() { return state && state.segment ? state.segment : null; }
function SegmentOp() { const seg = Segment(); return seg ? Ops().find(o => o.id === seg.opId) || null : null; }
function SelectedOp() { return Ops().find(o => o.id === selectedId) || null; }
function Done(op) { return Number(state && state.done && state.done[op.id]) || 0; }

// Carte promo affichée ? (même règle que l'overlay)
function CardVisible(seg, now = Date.now()) {
	const c = Cfg();
	if (c.trigger === 'permanent') return true;
	if (Number(seg.cardUntil) > now) return true;
	if (c.trigger === 'interval') {
		const period = Math.max(1, Number(c.interval) || 10) * 60000;
		const elapsed = now - Number(seg.startedAt || now);
		return elapsed >= 0 && (elapsed % period) < (Number(c.duration) || 30) * 1000;
	}
	return false;
}

function CardStatus(seg) {
	const c = Cfg();
	const now = Date.now();
	if (c.trigger === 'permanent') return 'toujours affichée';
	if (Number(seg.cardUntil) > now) return `affichée encore ${Math.ceil((Number(seg.cardUntil) - now) / 1000)} s`;
	if (c.trigger === 'interval') {
		const period = Math.max(1, Number(c.interval) || 10) * 60000;
		const elapsed = now - Number(seg.startedAt || now);
		const shownFor = (Number(c.duration) || 30) * 1000;
		const inCycle = elapsed % period;
		if (inCycle < shownFor) return `affichée encore ${Math.ceil((shownFor - inCycle) / 1000)} s`;
		const next = period - inCycle;
		return next >= 60000 ? `prochaine dans ${Math.ceil(next / 60000)} min` : `prochaine dans ${Math.ceil(next / 1000)} s`;
	}
	return c.chatCommand ? `sur commande (${c.chatCommand})` : 'sur commande';
}

////////////
// RENDU  //
////////////

function Render() {
	const disconnected = !demo && !connected;
	$('status').classList.toggle('on', demo || connected);
	$('status').title = demo ? 'Mode démo' : (connected ? 'Connecté à Streamer.bot' : 'Streamer.bot non connecté');
	$('panelDisconnected').hidden = !disconnected;
	$('sbTarget').textContent = `${ws.values.address}:${ws.values.port}`;
	$('panelMissingAction').hidden = demo || disconnected || actionFound;
	$('missingActionName').textContent = ws.values.actionName;
	const ready = demo || (connected && actionFound);
	$('panelNoOps').hidden = !ready || Ops().length > 0;
	$('main').hidden = !ready || Ops().length === 0;
	if ($('main').hidden) return;

	// Choix par défaut : l'opération à l'écran, sinon la première en cours
	if (!SelectedOp()) {
		const segOp = SegmentOp();
		const first = segOp || Ops().find(o => OpcIsCurrent(o)) || Ops()[0];
		selectedId = first ? first.id : null;
	}
	RenderList();
	RenderNow();
	RenderBrief();
	RenderActions();
}

function RenderList() {
	const list = $('opList');
	list.innerHTML = '';
	const seg = Segment();
	// En cours d'abord, puis les autres
	const ops = Ops().slice().sort((a, b) => Number(OpcIsCurrent(b)) - Number(OpcIsCurrent(a)));
	ops.forEach(op => {
		const row = Div('op-row');
		if (op.id === selectedId) row.classList.add('selected');
		if (!OpcIsCurrent(op)) row.classList.add('later');
		const info = Div('op-info');
		info.append(Div('op-name', op.name), Div('op-meta', OpcSummary(op, Done(op))));
		row.append(LogoEl(op), info);
		if (seg && seg.opId === op.id) row.appendChild(Div('op-live', 'À l’écran'));
		row.addEventListener('click', () => { selectedId = op.id; Render(); });
		list.appendChild(row);
	});
}

function SetIcon(button, name) {
	button.innerHTML = window.UIIcon ? window.UIIcon(name) : '';
}

function RenderNow() {
	const op = SelectedOp();
	const card = $('nowCard');
	card.hidden = !op;
	if (!op) return;
	const seg = Segment();
	const live = !!(seg && seg.opId === op.id);
	$('nowTitle').textContent = op.name;

	const segBtn = $('segmentButton');
	segBtn.classList.toggle('stop', live);
	segBtn.classList.toggle('start', !live);
	if (live) segBtn.innerHTML = ICON_STOP; else SetIcon(segBtn, 'play.fill');
	segBtn.title = live ? 'Arrêter le segment' : (seg ? 'Lancer ce segment (arrête le segment en cours)' : 'Lancer le segment');
	segBtn.setAttribute('aria-label', segBtn.title);

	const cardBtn = $('cardButton');
	SetIcon(cardBtn, 'eye');
	cardBtn.disabled = !live || Cfg().trigger === 'permanent';
	cardBtn.classList.toggle('on', live && CardVisible(seg));

	const lines = $('nowLines');
	lines.innerHTML = '';
	const line = (label, value, opts = {}) => {
		const l = Div('now-line');
		if (opts.dot) l.appendChild(Div('dot'));
		l.appendChild(document.createTextNode(label));
		const v = document.createElement('span');
		v.className = 'value';
		v.textContent = value;
		if (opts.live) v.dataset.live = opts.live;
		l.appendChild(v);
		if (opts.stepper) l.appendChild(opts.stepper);
		lines.appendChild(l);
	};
	if (live) {
		line('Segment en cours', Duration(Date.now() - Number(seg.startedAt)), { dot: true, live: 'timer' });
		line('Carte promo', CardStatus(seg), { live: 'card' });
	} else {
		line(`${OpcMentionText(op)}`, op.code ? `code ${op.code}` : '');
	}
	if (op.type === 'long') {
		const stepper = document.createElement('span');
		stepper.className = 'stepper';
		const minus = document.createElement('button');
		minus.type = 'button';
		minus.textContent = '−';
		minus.title = 'Une intégration de moins';
		minus.setAttribute('aria-label', minus.title);
		minus.addEventListener('click', () => Send('setDone', { opId: op.id, count: String(Math.max(0, Done(op) - 1)) }));
		const plus = document.createElement('button');
		plus.type = 'button';
		plus.textContent = '+';
		plus.title = 'Une intégration de plus';
		plus.setAttribute('aria-label', plus.title);
		plus.addEventListener('click', () => Send('setDone', { opId: op.id, count: String(Done(op) + 1) }));
		stepper.append(minus, plus);
		const k = live ? Number(seg.integration) || Done(op) + 1 : Done(op);
		line(live ? 'Intégration' : 'Intégrations faites', `${Math.min(k, op.count)} sur ${op.count}`, { stepper });
	}
}

function RenderBrief() {
	const box = $('brief');
	box.innerHTML = '';
	const op = SelectedOp();
	if (!op) return;
	const b = OpcParseBrief(op.brief);
	const checks = (state && state.checks && state.checks[op.id]) || [];
	const group = (title, count) => {
		const g = Div('group');
		const head = Div('group-head');
		const t = document.createElement('span');
		t.textContent = title;
		head.appendChild(t);
		if (count) { const c = document.createElement('span'); c.className = 'count'; c.textContent = count; head.appendChild(c); }
		g.appendChild(head);
		box.appendChild(g);
		return g;
	};
	if (!b.mention.length && !b.avoid.length && !b.deliverables.length) {
		const g = group('Brief');
		g.appendChild(Div('brief-empty', 'Aucun brief pour cette opération : collez-le sur la page de paramétrage (section Brief).'));
		return;
	}
	if (b.mention.length) {
		const doneCount = b.mention.filter((x, i) => checks.includes(i)).length;
		const g = group('À mentionner', `${doneCount} sur ${b.mention.length}`);
		b.mention.forEach((text, i) => {
			const on = checks.includes(i);
			const row = Div('brief-row check' + (on ? ' done' : ''));
			row.innerHTML = on ? TICK_ON : TICK_OFF;
			const label = document.createElement('span');
			label.className = 'label';
			label.textContent = text;
			row.appendChild(label);
			row.setAttribute('role', 'checkbox');
			row.setAttribute('aria-checked', String(on));
			row.tabIndex = 0;
			const toggle = () => Send('check', { opId: op.id, index: String(i), value: String(!on) });
			row.addEventListener('click', toggle);
			row.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } });
			g.appendChild(row);
		});
	}
	if (b.avoid.length) {
		const g = group('À éviter');
		b.avoid.forEach(text => g.appendChild(Div('brief-row', text)));
	}
	if (b.deliverables.length) {
		const g = group('Livrables');
		b.deliverables.forEach(d => {
			const row = Div('brief-row');
			const inner = Div('', d.title);
			if (d.details) { const small = document.createElement('small'); small.textContent = d.details; inner.appendChild(small); }
			row.appendChild(inner);
			g.appendChild(row);
		});
	}
}

// Toutes les secondes : chronomètre et état de la carte promo, sans reconstruire le dock
function Tick() {
	const seg = Segment();
	if (!seg || $('main').hidden) return;
	const timer = document.querySelector('[data-live="timer"]');
	if (timer) timer.textContent = Duration(Date.now() - Number(seg.startedAt));
	const card = document.querySelector('[data-live="card"]');
	if (card) card.textContent = CardStatus(seg);
	const op = SelectedOp();
	$('cardButton').classList.toggle('on', !!(op && seg.opId === op.id && CardVisible(seg)));
	RenderActions();
}

function RequestBusy() {
	const r = state && state.request;
	return !!(r && (r.status === 'pending' || r.status === 'claimed') && Date.now() - Number(r.at || 0) < 30000);
}

function RenderActions() {
	const op = SelectedOp();
	const c = Cfg();
	$('actions').hidden = !op;
	$('announceButton').disabled = !op || !(c.chatTwitch || c.chatYoutube);
	$('discordButton').hidden = !c.hasAnnonce;
	$('regieButton').hidden = !c.hasRegie;
	$('discordButton').disabled = $('regieButton').disabled = RequestBusy();
	$('discordNote').hidden = !!(c.hasAnnonce || c.hasRegie);
}

//////////////////
// STREAMER.BOT //
//////////////////

async function Send(mode, extra = {}) {
	const args = { mode, ...extra };
	if (demo) { LocalApply(args); return; }
	if (!sbClient || !connected) { Toast('Streamer.bot n’est pas connecté'); return; }
	try {
		const response = await sbClient.doAction({ name: ws.values.actionName }, args);
		if (response && response.status && response.status !== 'ok')
			Toast('Erreur Streamer.bot : ' + (response.error || response.status));
	} catch (e) {
		console.error(e);
		Toast('Impossible de lancer l’action');
	}
	setTimeout(RefreshData, 700); // filet de sécurité si l'événement n'arrive pas
}

// Suivi de la demande de publication Discord (traitée par l'overlay d'OBS)
function TrackRequest() {
	const r = state && state.request;
	if (!r || !lastRequest || Number(r.n) !== lastRequest.n) return;
	if (r.status === lastRequest.status) return;
	lastRequest.status = r.status;
	const what = r.kind === 'regie' ? 'Brief envoyé à la régie' : 'Annonce publiée sur Discord';
	if (r.status === 'done') { Toast(what); clearTimeout(requestTimer); }
	if (r.status === 'error') { Toast('Discord : ' + (r.error || 'envoi impossible')); clearTimeout(requestTimer); }
}

function RequestDiscord(kind) {
	const op = SelectedOp();
	if (!op) return;
	if (RequestBusy()) { Toast('Une publication est déjà en cours'); return; }
	lastRequest = { n: (Number(state.request && state.request.n) || 0) + 1, status: 'pending' };
	Send('request', { kind, opId: op.id });
	clearTimeout(requestTimer);
	requestTimer = setTimeout(() => {
		if (lastRequest && lastRequest.status === 'pending') Toast('Pas de réponse : l’overlay est-il ouvert dans OBS, avec les webhooks dans son URL ?');
	}, 8000);
}

// Mode démo : l'action est simulée localement
function LocalApply(a) {
	const now = Date.now();
	const c = Cfg();
	if (a.mode === 'start') {
		if (state.segment && state.segment.opId !== a.opId && now - state.segment.startedAt >= 60000) state.done[state.segment.opId] = (state.done[state.segment.opId] || 0) + 1;
		state.segment = { opId: a.opId, startedAt: now, integration: (state.done[a.opId] || 0) + 1, cardUntil: now + (Number(c.duration) || 30) * 1000 };
		state.checks[a.opId] = [];
		if (a.text) Toast(`Chat : ${a.text}`);
	}
	if (a.mode === 'stop' && state.segment) {
		if (now - state.segment.startedAt >= 60000) state.done[state.segment.opId] = (state.done[state.segment.opId] || 0) + 1;
		state.segment = null;
	}
	if (a.mode === 'card' && state.segment) state.segment.cardUntil = now + (Number(c.duration) || 30) * 1000;
	if (a.mode === 'check') {
		const list = state.checks[a.opId] || [];
		const i = Number(a.index);
		state.checks[a.opId] = a.value === 'true' ? list.concat(list.includes(i) ? [] : [i]) : list.filter(x => x !== i);
	}
	if (a.mode === 'setDone') state.done[a.opId] = Math.max(0, Number(a.count) || 0);
	if (a.mode === 'say') Toast(`Chat : ${a.text}`);
	if (a.mode === 'request') Toast(a.kind === 'regie' ? 'Démo : brief envoyé à la régie' : 'Démo : annonce publiée sur Discord');
	state.updated = now;
	Render();
}

function DemoState() {
	const s = DefaultState();
	const today = new Date();
	const fmt = (d) => d.toLocaleDateString('fr-FR');
	const end = new Date(today.getFullYear(), today.getMonth() + 2, 28);
	s.config = {
		trigger: 'interval', interval: 10, duration: 30, chatCommand: '!code', chatReply: '{marque} : {avantage} avec le code {code} {lien}',
		announce: 'start', announceText: '{mention} avec {marque} : {avantage} avec le code {code} {lien}', chatTwitch: true, chatYoutube: false,
		hasAnnonce: true, hasRegie: true,
		ops: [
			{
				id: 'marque', name: 'Marque', logo: '', color: '#30D158', mention: 'collab', type: 'long', start: fmt(today), end: fmt(end), count: 5,
				code: 'CODE10', offer: '-10 % sur ta commande', link: 'https://exemple.fr', qr: true, banner: '',
				brief: '# À mentionner\n- Présenter le principe en une phrase\n- Donner le code et l’avantage\n- Montrer le produit à l’écran\n- Rappeler que c’est sans engagement\n\n# À éviter\n- Citer une marque concurrente\n\n# Livrables\n- TikTok, 45 s | Le produit en action, logo visible au début | avant le 15/12\n- Short YouTube, 30 s | Réaction à la découverte | avant le 20/12'
			},
			{ id: 'jeu', name: 'Jeu', logo: '', color: '#5E5CE6', mention: 'pub', type: 'once', date: fmt(today), count: 1, code: '', offer: 'Disponible maintenant', link: '', qr: false, banner: '', brief: '' }
		]
	};
	s.done = { marque: 2 };
	return s;
}

function SetState(raw) {
	const parsed = ParseOpc(raw);
	if (!parsed) return;
	if (state && Number(parsed.updated) < Number(state.updated)) return;
	state = parsed;
	TrackRequest();
	Render();
}

async function RefreshData() {
	if (!sbClient || !connected) return;
	try {
		const response = await sbClient.getGlobal(OPC_VARIABLE, true);
		if (response && response.status === 'ok' && response.variable && response.variable.value) { SetState(response.variable.value); return; }
	} catch (e) {
		// Variable absente : Streamer.bot répond par une erreur
	}
	if (!state) state = DefaultState();
	Render();
}

async function CheckAction() {
	if (!sbClient || !connected) return;
	try {
		const response = await sbClient.getActions();
		const wanted = ws.values.actionName.trim().toLowerCase();
		actionFound = (response.actions || []).some(a => String(a.name).trim().toLowerCase() === wanted);
	} catch (e) {
		actionFound = false;
	}
	if (actionFound) RefreshData();
	Render();
}

function ConnectStreamerBot() {
	const { address: host, port } = ws.values;
	if (sbClient && host === sbHost && port === sbPort) return; // pas de reconnexion inutile

	if (sbClient) { try { sbClient.disconnect(); } catch (e) { } }
	sbHost = host;
	sbPort = port;
	connected = false;

	sbClient = new StreamerbotClient({
		host,
		port,
		onConnect: () => {
			connected = true;
			try { localStorage.setItem(CONNECTION_KEY, JSON.stringify({ address: host, port })); } catch (e) { }
			CheckAction();
		},
		onDisconnect: () => { connected = false; Render(); }
	});

	sbClient.on('General.Custom', ({ data: ev }) => {
		if (ev && ev.source === OPC_SOURCE) SetState(ev.data);
	});
	sbClient.on('Application.ActionAdded', CheckAction);
	sbClient.on('Application.ActionUpdated', CheckAction);
	sbClient.on('Application.ActionDeleted', CheckAction);

	// Le dock transmet aussi la commande du chat (l'action ignore les doublons de l'overlay)
	OpcChat.start({
		sbClient,
		getConfig: () => (actionFound && state ? state.config : null),
		getState: () => state,
		send: (args) => sbClient.doAction({ name: ws.values.actionName }, args).catch(() => { })
	});
}

/////////////////////
// INTERACTIONS UI //
/////////////////////

function Bind() {
	$('segmentButton').addEventListener('click', () => {
		const op = SelectedOp();
		if (!op) return;
		const seg = Segment();
		if (seg && seg.opId === op.id) { Send('stop'); return; }
		const c = Cfg();
		const text = c.announce && c.announce !== 'off' ? OpcFormat(c.announceText, op) : '';
		Send('start', { opId: op.id, text });
	});
	$('cardButton').addEventListener('click', () => Send('card'));
	$('announceButton').addEventListener('click', () => {
		const op = SelectedOp();
		if (!op) return;
		const c = Cfg();
		const text = OpcFormat(c.announceText || '{mention} avec {marque} : {avantage} avec le code {code} {lien}', op);
		Send('say', { text });
		if (!demo) Toast('Annonce envoyée dans le chat');
	});
	$('discordButton').addEventListener('click', () => RequestDiscord('annonce'));
	$('regieButton').addEventListener('click', () => RequestDiscord('regie'));
	$('recheckButton').addEventListener('click', CheckAction);
}

///////////////
// DÉMARRAGE //
///////////////

(async function Init() {
	try {
		ws = await WidgetSettings.load('dock.json', () => { ConnectStreamerBot(); Render(); });
	} catch (e) {
		console.error('[Op commerciale] Réglages du dock illisibles :', e);
		return;
	}

	// Connexion : paramètres de l'URL, sinon dernière connexion réussie mémorisée dans le dock
	const urlParams = new URL(window.location.href).searchParams;
	try {
		const saved = JSON.parse(localStorage.getItem(CONNECTION_KEY) || 'null');
		if (saved && !urlParams.has('address') && saved.address) ws.values.address = saved.address;
		if (saved && !urlParams.has('port') && saved.port) ws.values.port = Number(saved.port) || ws.values.port;
	} catch (e) { }
	$('sbAddressInput').value = ws.values.address;
	$('sbPortInput').value = ws.values.port;
	$('sbConnectButton').addEventListener('click', () => {
		ws.values.address = $('sbAddressInput').value.trim() || '127.0.0.1';
		ws.values.port = Number($('sbPortInput').value) || 8080;
		ConnectStreamerBot();
		Render();
	});

	demo = ws.demo;
	Bind();
	// Chronomètre du segment et état de la carte promo
	setInterval(Tick, 1000);
	if (demo) { state = DemoState(); Render(); return; }
	state = DefaultState();
	Render();
	ConnectStreamerBot();
})();
