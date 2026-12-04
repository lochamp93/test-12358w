// Op commerciale : overlay
// Les réglages viennent de settings/settings.json (valeurs par défaut, bornes, conditions)
// et de l'URL. Aucune valeur par défaut n'est redéfinie ici.
// L'état (segment en cours, carte promo, intégrations, demandes Discord) vit dans la variable
// Streamer.bot « opCommerciale », gérée par l'action « Op commerciale | Gérer ».
// L'overlay d'OBS publie la liste des opérations pour le dock, affiche la mention et la carte
// promo, transmet la commande du chat, envoie les annonces répétées et publie sur Discord.

const widgetEl = document.getElementById('widget');
const stageEl = document.getElementById('stage');
const mockEl = document.getElementById('mock');

let ws = null;               // réglages (module commun WidgetSettings)
let sbClient = null, sbHost = null, sbPort = null;
let connected = false;
let realState = null;        // contenu de la variable Streamer.bot
let blockEl = null;          // bloc affiché
let blockKey = '';           // opération et segment affichés
let previewMode = 'card';    // aperçu : 'card' (carte dépliée) ou 'mention' (mention seule)
let lastRequestN = null;     // dernière demande Discord déjà vue
let requestDoing = null;
let configTimer = null;
let lastSentConfig = '';     // dernière configuration envoyée (évite de la renvoyer en boucle)
let lastAnnounce = '';
let currentMock = '';        // aperçu ouvert (chat, Discord, brief) : redessiné à chaque réglage
const INSTANCE = Math.random().toString(36).slice(2, 10);

function Ops() { return OpcOpsFromValues(ws.values); }

// Opération modifiée sur la page de paramétrage (aperçu)
function EditedOp() {
	const ops = Ops();
	const n = parseInt(ws.values.editOp, 10);
	return ops.find(o => o.n === n) || ops[0] || null;
}

////////////////////
// RENDU / STYLES //
////////////////////

function Luminance(hex) {
	const h = String(hex).replace('#', '');
	const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
	return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function Contrast(a, b) {
	const la = Luminance(a), lb = Luminance(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function Mix(a, b, t) {
	const pa = String(a).replace('#', ''), pb = String(b).replace('#', '');
	const out = [0, 2, 4].map(i => Math.round(parseInt(pa.slice(i, i + 2), 16) * (1 - t) + parseInt(pb.slice(i, i + 2), 16) * t));
	return '#' + out.map(v => v.toString(16).padStart(2, '0')).join('');
}
// Couleur de la marque, assombrie ou éclaircie si elle se lit mal sur le fond de la carte
function Readable(fg, bg) {
	if (Contrast(fg, bg) >= 3) return fg;
	const toward = Contrast('#000000', bg) > Contrast('#FFFFFF', bg) ? '#000000' : '#FFFFFF';
	for (let t = 0.2; t <= 1; t += 0.2) {
		const c = Mix(fg, toward, t);
		if (Contrast(c, bg) >= 3) return c;
	}
	return toward;
}

function ApplySettings() {
	const s = ws.values;
	const font = String(s.font || '').trim().replace(/["']/g, '');
	widgetEl.style.setProperty('--font', font ? `"${font}"` : '"SF Pro Overlay"');
	widgetEl.style.setProperty('--scale', String(Math.max(0.5, Math.min(3, Number(s.scale) / 100 || 1))));
	widgetEl.className = `layout-${s.layout} theme-${s.theme} in-${s.animIn}`;
	blockKey = ''; // le bloc est reconstruit avec les nouveaux réglages, sans animation
	Render(false);
	if (ws.demo && currentMock && typeof window[currentMock] === 'function') window[currentMock]();
	QueueConfig();
}

// QR code du lien (module qrcode-generator), en SVG
function QrSvg(text) {
	if (!text || typeof window.qrcode !== 'function') return '';
	try {
		const q = window.qrcode(0, 'M');
		q.addData(text);
		q.make();
		const n = q.getModuleCount();
		let path = '';
		for (let r = 0; r < n; r++)
			for (let c = 0; c < n; c++)
				if (q.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;
		return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" aria-hidden="true"><path d="${path}" fill="#000"/></svg>`;
	} catch (e) {
		return '';
	}
}

function LogoEl(op) {
	const el = document.createElement('div');
	el.className = 'logo';
	el.textContent = OpcInitial(op.name);
	if (/^(https:|data:image\/)/i.test(op.logo)) {
		const img = document.createElement('img');
		img.alt = '';
		img.onload = () => { el.textContent = ''; el.appendChild(img); };
		img.src = op.logo;
	}
	return el;
}

function Span(className, text) {
	const el = document.createElement('span');
	el.className = className;
	el.textContent = text;
	return el;
}

// Bloc : mention (toujours visible) + carte promo repliable
function BuildBlock(op) {
	const s = ws.values;
	const block = document.createElement('div');
	block.className = 'opc';
	block.style.setProperty('--brand', op.color);
	const cardBg = s.theme === 'dark' ? '#1C1C1E' : (s.layout === 'banner' ? '#FFFFFF' : '#F2F2F7');
	block.style.setProperty('--code', Readable(op.color, cardBg));

	const box = document.createElement('div');
	box.className = 'box';

	const tag = document.createElement('div');
	tag.className = 'tag';
	tag.append(Span('t-mention', OpcMentionText(op)), Span('t-brand', op.name));

	const fold = document.createElement('div');
	fold.className = 'fold';
	const inner = document.createElement('div');
	inner.className = 'fold-inner';
	const content = document.createElement('div');
	content.className = 'content';

	const info = document.createElement('div');
	info.className = 'info';
	info.append(Span('name', op.name));
	if (op.offer) info.append(Span('offer', op.offer));

	content.append(LogoEl(op), info);
	if (op.code) {
		const code = document.createElement('div');
		code.className = 'code-wrap';
		code.append(Span('code-label', 'code'), Span('code', op.code));
		content.appendChild(code);
	}
	const cmd = String(s.chatCommand || '').trim();
	if (cmd && op.code) content.appendChild(Span('hint', `Tape ${cmd} dans le chat`));
	const qrSvg = op.qr && s.layout !== 'minimal' ? QrSvg(op.link) : '';
	const qr = document.createElement('div');
	qr.className = 'qr';
	qr.innerHTML = qrSvg;
	if (!qrSvg) block.classList.add('no-qr');
	content.appendChild(qr);
	// Bandeau : le QR code se range à côté du code
	if (s.layout === 'banner' && qrSvg) { const cw = content.querySelector('.code-wrap'); if (cw) cw.appendChild(qr); }

	inner.appendChild(content);
	fold.appendChild(inner);
	box.append(tag, fold);
	block.appendChild(box);
	return block;
}

// Carte promo dépliée ? (la mention, elle, reste affichée pendant tout le segment)
function CardVisible(seg, now = Date.now()) {
	const s = ws.values;
	if (s.trigger === 'permanent') return true;
	if (Number(seg.cardUntil) > now) return true;
	if (s.trigger === 'interval') {
		const period = Math.max(1, Number(s.interval)) * 60000;
		const elapsed = now - Number(seg.startedAt || now);
		return elapsed >= 0 && (elapsed % period) < Number(s.duration) * 1000;
	}
	return false;
}

// Ce qu'il faut afficher maintenant : { op, key, expanded } ou null
function Target() {
	if (ws.demo) {
		const op = EditedOp();
		if (!op) return null;
		return { op, key: `demo:${op.id}`, expanded: previewMode !== 'mention' };
	}
	const seg = realState && realState.segment;
	if (!seg) return null;
	const op = Ops().find(o => o.id === seg.opId);
	if (!op) return null;
	return { op, key: `${op.id}:${seg.startedAt}`, expanded: CardVisible(seg) };
}

function Leave(el) {
	if (!el) return;
	el.classList.remove('enter');
	el.classList.add('leave');
	const done = () => { if (el.parentNode) el.parentNode.removeChild(el); };
	el.addEventListener('animationend', done, { once: true });
	setTimeout(done, 600);
}

// animate : animation d'entrée quand une nouvelle opération arrive
function Render(animate = true) {
	const t = Target();
	if (!t) {
		if (blockEl) Leave(blockEl);
		blockEl = null;
		blockKey = '';
		return;
	}
	if (t.key !== blockKey || !blockEl) {
		const fresh = !blockEl || animate;
		if (blockEl) { if (animate) Leave(blockEl); else blockEl.remove(); }
		blockEl = BuildBlock(t.op);
		blockKey = t.key;
		// Première apparition : la carte se déplie juste après l'entrée du bloc
		blockEl.classList.toggle('expanded', !fresh && t.expanded);
		if (fresh) {
			blockEl.classList.add('enter');
			blockEl.addEventListener('animationend', () => blockEl && blockEl.classList.remove('enter'), { once: true });
		}
		stageEl.appendChild(blockEl);
		if (fresh && t.expanded) {
			const el = blockEl;
			setTimeout(() => { if (el === blockEl) el.classList.add('expanded'); }, 350);
		}
		return;
	}
	blockEl.classList.toggle('expanded', t.expanded);
}

//////////////////
// STREAMER.BOT //
//////////////////

function Send(args) {
	if (!sbClient || !connected) return Promise.resolve(null);
	return sbClient.doAction({ name: ws.values.actionName }, args).catch(e => { console.error('[Op commerciale] Action impossible :', e); return null; });
}

function WebhookURL(id) {
	const url = String(ws.values[id] || '').trim();
	return /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(url) ? url : '';
}

// Réglages utiles à l'action et au dock (jamais l'URL des webhooks)
function PublicConfig() {
	const s = ws.values;
	return {
		ops: Ops().map(o => {
			const c = Object.assign({}, o);
			delete c.n;
			return c;
		}),
		layout: s.layout,
		trigger: s.trigger,
		interval: Number(s.interval),
		duration: Number(s.duration),
		chatCommand: String(s.chatCommand || '').trim(),
		chatReply: String(s.chatReply || ''),
		chatCooldown: Number(s.chatCooldown),
		announce: s.announce,
		announceInterval: Number(s.announceInterval),
		announceText: String(s.announceText || ''),
		chatTwitch: !!s.chatTwitch,
		chatYoutube: !!s.chatYoutube,
		hasAnnonce: !!WebhookURL('webhook'),
		hasRegie: !!WebhookURL('webhookRegie')
	};
}

// L'overlay d'OBS publie ses réglages dans la variable (jamais l'aperçu de la page de paramétrage)
function QueueConfig() {
	if (ws.demo) return;
	clearTimeout(configTimer);
	configTimer = setTimeout(() => {
		if (!connected || !realState) return;
		const cfg = JSON.stringify(PublicConfig());
		if (cfg === lastSentConfig || cfg === JSON.stringify(realState.config)) return;
		lastSentConfig = cfg;
		Send({ mode: 'config', config: cfg });
	}, 600);
}

function OnState(state) {
	realState = state;
	Render();
	QueueConfig();
	if (!ws.demo) CheckRequest(state);
}

function SetRealState(raw) {
	const parsed = ParseOpc(raw);
	if (!parsed) return;
	if (realState && Number(parsed.updated) < Number(realState.updated)) return; // ancienne valeur arrivée en retard
	OnState(parsed);
}

async function RefreshFromStreamerBot() {
	if (!sbClient) return;
	try {
		const response = await sbClient.getGlobal(OPC_VARIABLE, true);
		if (response && response.status === 'ok' && response.variable) { SetRealState(response.variable.value); return; }
	} catch (e) { }
	// Pas encore de variable : l'action la crée avec les réglages de l'overlay
	if (!ws.demo) Send({ mode: 'config', config: JSON.stringify(PublicConfig()) });
}

function ConnectStreamerBot() {
	const host = ws.values.address;
	const port = ws.values.port;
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
			lastSentConfig = '';
			console.log(`[Op commerciale] Connecté à Streamer.bot (${host}:${port})`);
			RefreshFromStreamerBot();
		},
		onDisconnect: () => { connected = false; console.warn('[Op commerciale] Déconnecté de Streamer.bot'); }
	});

	sbClient.on('General.Custom', ({ data }) => {
		if (data && data.source === OPC_SOURCE) SetRealState(data.data);
	});

	// Commande du chat transmise à l'action (jamais depuis l'aperçu de la page de paramétrage)
	if (!ws.demo) {
		OpcChat.start({
			sbClient,
			getConfig: () => PublicConfig(),
			getState: () => realState,
			send: (args) => Send(args)
		});
	}
}

// Toutes les secondes : carte promo (intervalle, fin de durée) et annonces répétées
function Tick() {
	if (!ws) return;
	Render();
	if (ws.demo || !connected || !realState || !realState.segment) return;
	const s = ws.values;
	if (s.announce !== 'interval') return;
	const seg = realState.segment;
	const period = Math.max(2, Number(s.announceInterval)) * 60000;
	const k = Math.floor((Date.now() - Number(seg.startedAt)) / period);
	if (k < 1) return;
	const key = `announce:${seg.startedAt}:${k}`;
	if (key === lastAnnounce) return;
	lastAnnounce = key;
	const op = Ops().find(o => o.id === seg.opId);
	if (op) Send({ mode: 'say', text: OpcFormat(s.announceText, op), msgId: key }); // l'action ignore les doublons
}

/////////////
// DISCORD //
/////////////

function Cut(text, max) {
	const t = String(text || '');
	return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

function Bullets(list) {
	return list.length ? Cut(list.map(x => `• ${x}`).join('\n'), 1024) : 'Rien de particulier';
}

function FrDate(text) {
	const d = OpcParseDate(text);
	return d ? d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : '';
}

// Annonce publique de l'opération
function AnnonceEmbed(op) {
	const fields = [];
	if (op.code) fields.push({ name: 'Code', value: Cut(op.code, 1024), inline: true });
	if (op.type === 'long' && FrDate(op.end)) fields.push({ name: 'Valable jusqu’au', value: FrDate(op.end), inline: true });
	if (op.link) fields.push({ name: 'Lien', value: Cut(op.link, 1024), inline: true });
	const embed = {
		title: Cut(op.name, 256),
		description: Cut(OpcFormat(ws.values.discordText, op), 4096),
		color: OpcColorInt(op.color),
		fields,
		footer: { text: `${OpcMentionText(op)} · ${op.name}` }
	};
	if (/^https:\/\//i.test(op.link)) embed.url = op.link;
	if (/^https:\/\//i.test(op.logo)) embed.thumbnail = { url: op.logo };
	if (/^https:\/\//i.test(op.banner)) embed.image = { url: op.banner };
	return embed;
}

// Brief envoyé au salon de la régie
function RegieEmbed(op, seg) {
	const b = OpcParseBrief(op.brief);
	let title = `Brief · ${op.name}`;
	if (op.type === 'long') {
		const k = seg && seg.integration ? Number(seg.integration) : ((realState && realState.done && Number(realState.done[op.id])) || 0) + 1;
		title += `, intégration ${Math.min(k, op.count)} sur ${op.count}`;
	}
	const footer = [];
	if (op.code) footer.push(`Code ${op.code}`);
	if (seg && seg.startedAt) footer.push(`segment lancé à ${new Date(Number(seg.startedAt)).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`);
	return {
		title: Cut(title, 256),
		color: OpcColorInt(op.color),
		fields: [
			{ name: 'À mentionner', value: Bullets(b.mention) },
			{ name: 'À éviter', value: Bullets(b.avoid) },
			{ name: 'Livrables', value: Bullets(b.deliverables.map(d => (d.details ? `${d.title} : ${d.details}` : d.title))) }
		],
		footer: footer.length ? { text: footer.join(' · ') } : undefined
	};
}

async function PostEmbed(url, embed, test) {
	const payload = { embeds: [embed], allowed_mentions: { parse: [] } };
	if (test) payload.content = 'Test depuis la page de paramétrage';
	const response = await fetch(url + (url.includes('?') ? '&' : '?') + 'wait=true', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload)
	});
	if (!response.ok) {
		let detail = '';
		try { detail = (await response.json()).message || ''; } catch (e) { }
		throw new Error(`Discord a refusé l’envoi (${response.status}${detail ? ' : ' + detail : ''})`);
	}
}

// Demande du dock : une seule instance de l'overlay la traite
function CheckRequest(state) {
	const r = state.request || {};
	const n = Number(r.n) || 0;
	if (lastRequestN === null) {
		// Première lecture : les anciennes demandes sont ignorées, sauf une demande toute récente
		const recent = r.status === 'pending' && Date.now() - Number(r.at || 0) < 15000;
		lastRequestN = recent ? n - 1 : n;
	}
	const urlFor = (kind) => WebhookURL(kind === 'regie' ? 'webhookRegie' : 'webhook');
	if (n > lastRequestN && r.status === 'pending') {
		lastRequestN = n;
		if (urlFor(r.kind)) Send({ mode: 'requestClaim', n: String(n), by: INSTANCE });
	}
	if (r.status === 'claimed' && r.claimedBy === INSTANCE && requestDoing !== n) {
		requestDoing = n;
		const op = Ops().find(o => o.id === r.opId);
		if (!op) { Send({ mode: 'requestDone', n: String(n), ok: 'false', error: 'Opération introuvable' }); return; }
		const seg = state.segment && state.segment.opId === op.id ? state.segment : null;
		const embed = r.kind === 'regie' ? RegieEmbed(op, seg) : AnnonceEmbed(op);
		PostEmbed(urlFor(r.kind), embed, false)
			.then(() => Send({ mode: 'requestDone', n: String(n), ok: 'true' }))
			.catch(e => {
				console.error('[Op commerciale] Publication impossible :', e);
				Send({ mode: 'requestDone', n: String(n), ok: 'false', error: String((e && e.message) || e).slice(0, 200) });
			});
	}
}

/////////////////////////////////////////////
// PAGE DE PARAMÉTRAGE : liste des opérations //
/////////////////////////////////////////////

function PostToSettings(message) {
	if (!ws.demo || window.parent === window) return;
	try { window.parent.postMessage(message, '*'); } catch (e) { }
}

function OpCount() { return Math.max(0, Math.min(OPC_MAX, parseInt(ws.values.opCount, 10) || 0)); }

// Suffixes des réglages d'une opération (op1Name → Name…)
function OpSuffixes() {
	return ws.definition.settings.map(x => /^op1([A-Z].*)$/.exec(x.id)).filter(Boolean).map(m => m[1]);
}

// « Opération à modifier » : les opérations existantes (par leur nom), puis « Nouvelle opération »
function PostOpOptions() {
	const s = ws.values;
	const options = [];
	for (let n = 1; n <= OpCount(); n++) {
		const name = String(s[`op${n}Name`] || '').trim();
		options.push({ value: String(n), label: name || `Opération ${n} (sans nom)` });
	}
	if (OpCount() < OPC_MAX) options.push({ value: 'new', label: '+ Nouvelle opération' });
	PostToSettings({ type: 'widget-options', id: 'editOp', options });
}

function ManageOps(values) {
	if (!ws.demo) return;
	const count = OpCount();
	if (values.editOp === 'new') {
		if (count >= OPC_MAX) { PostToSettings({ type: 'widget-set', values: { editOp: '1' } }); return; }
		const n = count + 1;
		const reset = {};
		for (const suffix of OpSuffixes()) {
			const def = ws.definition.settings.find(x => x.id === `op${n}${suffix}`);
			if (def) reset[def.id] = def.defaultValue;
		}
		reset[`op${n}Name`] = '';
		reset.opCount = String(n);
		reset.editOp = String(n);
		PostToSettings({ type: 'widget-set', values: reset });
		return;
	}
	const edit = parseInt(values.editOp, 10);
	if (count > 0 && (!edit || edit > count)) { PostToSettings({ type: 'widget-set', values: { editOp: String(count) } }); return; }
	PostOpOptions();
}

// « Supprimer cette opération » : les suivantes remontent d'un cran
window.DeleteOp = function () {
	const s = ws.values;
	const count = OpCount();
	const n = parseInt(s.editOp, 10);
	if (!n || n > count) return;
	const changes = {};
	for (let k = n; k < count; k++)
		for (const suffix of OpSuffixes())
			if (`op${k + 1}${suffix}` in s) changes[`op${k}${suffix}`] = s[`op${k + 1}${suffix}`];
	for (const suffix of OpSuffixes()) {
		const def = ws.definition.settings.find(x => x.id === `op${count}${suffix}`);
		if (def) changes[def.id] = def.defaultValue;
	}
	changes[`op${count}Name`] = '';
	changes.opCount = String(count - 1);
	changes.editOp = count - 1 > 0 ? String(Math.min(n, count - 1)) : 'new';
	PostToSettings({ type: 'widget-set', values: changes });
};

////////////////////////////////////////
// APERÇU : boutons « Prévisualiser » //
////////////////////////////////////////

function Toast(text, status) {
	let t = document.getElementById('previewToast');
	if (!t) { t = document.createElement('div'); t.id = 'previewToast'; document.body.appendChild(t); }
	t.textContent = text;
	t.dataset.status = status || '';
	t.classList.add('on');
	clearTimeout(Toast.timer);
	Toast.timer = setTimeout(() => t.classList.remove('on'), 4000);
}

function Mock(el, name) {
	currentMock = el ? (name || '') : '';
	mockEl.innerHTML = '';
	if (el) { mockEl.appendChild(el); mockEl.hidden = false; }
	else mockEl.hidden = true;
}

function El(tag, className, text) {
	const el = document.createElement(tag);
	if (className) el.className = className;
	if (text !== undefined) el.textContent = text;
	return el;
}

// Carte dépliée, animation d'entrée rejouée
window.PreviewCard = function () {
	Mock(null);
	previewMode = 'card';
	blockKey = '';
	if (blockEl) { blockEl.remove(); blockEl = null; }
	Render(true);
};

// Mention seule (entre deux apparitions de la carte)
window.PreviewMention = function () {
	Mock(null);
	previewMode = 'mention';
	Render(false);
};

window.PreviewChat = function () {
	const op = EditedOp();
	if (!op) return;
	const s = ws.values;
	const box = El('div', 'mock-chat');
	const line = (who, color, text) => {
		const l = El('div', 'line');
		const w = El('span', 'who', `${who}:`);
		w.style.color = color;
		l.append(w, document.createTextNode(text));
		return l;
	};
	if (s.announce !== 'off') {
		box.appendChild(El('div', 'caption', s.announce === 'interval' ? `Annonce au lancement du segment, puis toutes les ${s.announceInterval} min` : 'Annonce au lancement du segment'));
		box.appendChild(line('Bot', '#00A8FC', OpcFormat(s.announceText, op)));
	}
	const cmd = String(s.chatCommand || '').trim();
	if (cmd) {
		box.appendChild(El('div', 'caption', 'Réponse à la commande'));
		box.appendChild(line('Pseudo', '#FF7F50', cmd));
		box.appendChild(line('Bot', '#00A8FC', OpcFormat(s.chatReply, op)));
	}
	if (!cmd && s.announce === 'off') box.appendChild(El('div', 'caption', 'Aucun message dans le chat : commande et annonce désactivées'));
	Mock(box, 'PreviewChat');
};

// Message Discord tel qu'il sera publié (même objet que l'envoi réel)
function DiscordMock(embed, note) {
	const wrap = El('div', 'mock-discord');
	const msg = El('div', 'msg');
	const main = El('div', 'main');
	const head = El('div', 'head');
	head.append(El('span', 'user', 'Op commerciale'), El('span', 'app', 'APP'), El('span', 'time', `Aujourd’hui à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`));
	main.appendChild(head);
	const e = El('div', 'embed');
	e.style.setProperty('--embed', '#' + Number(embed.color || 0).toString(16).padStart(6, '0'));
	const top = El('div', 'embed-top');
	const text = El('div', 'embed-text');
	if (embed.title) text.appendChild(El('div', 'embed-title' + (embed.url ? ' link' : ''), embed.title));
	if (embed.description) text.appendChild(El('div', 'embed-desc', embed.description));
	if (embed.fields && embed.fields.length) {
		const fields = El('div', 'fields');
		embed.fields.forEach(f => {
			const fe = El('div', 'field' + (f.inline ? '' : ' block'));
			fe.append(El('div', 'field-name', f.name), El('div', 'field-value', f.value));
			fields.appendChild(fe);
		});
		text.appendChild(fields);
	}
	top.appendChild(text);
	if (embed.thumbnail) { const img = El('img', 'thumb'); img.alt = ''; img.src = embed.thumbnail.url; img.onerror = () => img.remove(); top.appendChild(img); }
	e.appendChild(top);
	if (embed.image) { const img = El('img', 'image'); img.alt = ''; img.src = embed.image.url; img.onerror = () => img.remove(); e.appendChild(img); }
	if (embed.footer && embed.footer.text) e.appendChild(El('div', 'footer', embed.footer.text));
	main.appendChild(e);
	msg.append(El('div', 'avatar'), main);
	wrap.appendChild(msg);
	if (note) wrap.appendChild(El('div', 'note', note));
	return wrap;
}

window.PreviewDiscord = function () {
	const op = EditedOp();
	if (!op) return;
	Mock(DiscordMock(AnnonceEmbed(op), WebhookURL('webhook') ? '' : 'Collez le webhook des annonces pour publier depuis le dock'), 'PreviewDiscord');
};

window.PreviewRegie = function () {
	const op = EditedOp();
	if (!op) return;
	Mock(DiscordMock(RegieEmbed(op, { startedAt: Date.now(), integration: 1 }), WebhookURL('webhookRegie') ? '' : 'Collez le webhook de la régie pour l’envoyer depuis le dock'), 'PreviewRegie');
};

// Brief tel que le dock l'affichera
window.PreviewBrief = function () {
	const op = EditedOp();
	if (!op) return;
	const b = OpcParseBrief(op.brief);
	const box = El('div', 'mock-brief');
	const group = (title, rows, count) => {
		const g = El('div', 'group');
		const t = El('div', 'group-title', title);
		if (count) t.appendChild(El('span', '', count));
		g.appendChild(t);
		if (!rows.length) g.appendChild(El('div', 'empty', 'Rien de particulier'));
		rows.forEach(r => {
			const row = El('div', 'row', r.title || r);
			if (r.details) row.appendChild(El('small', '', r.details));
			g.appendChild(row);
		});
		return g;
	};
	if (!b.mention.length && !b.avoid.length && !b.deliverables.length) {
		const g = El('div', 'group');
		g.appendChild(El('div', 'empty', 'Aucune section reconnue : collez la réponse de votre IA (titres « # À mentionner », « # À éviter », « # Livrables »).'));
		box.appendChild(g);
	} else {
		box.appendChild(group('À mentionner', b.mention, `0 sur ${b.mention.length}`));
		box.appendChild(group('À éviter', b.avoid));
		box.appendChild(group('Livrables', b.deliverables));
	}
	Mock(box, 'PreviewBrief');
};

async function TestSend(id, embed) {
	const url = WebhookURL(id);
	if (!url) { Toast('Collez d’abord l’URL du webhook Discord', 'error'); return; }
	Toast('Envoi en cours…');
	try {
		await PostEmbed(url, embed, true);
		Toast(`Envoyé à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`, 'ok');
	} catch (e) {
		Toast(String((e && e.message) || e), 'error');
	}
}

window.TestDiscord = function () { const op = EditedOp(); if (op) TestSend('webhook', AnnonceEmbed(op)); };
window.TestRegie = function () { const op = EditedOp(); if (op) TestSend('webhookRegie', RegieEmbed(op, { startedAt: Date.now(), integration: 1 })); };

////////////////
// CALENDRIER //
////////////////

// Événement du live : date et heure de la page de paramétrage (sinon la date de l'opération à 20 h)
function CalEvent() {
	const op = EditedOp();
	if (!op) return null;
	let start = OpcParseDateTime(ws.values.calDate);
	if (!start) {
		const d = OpcParseDate(op.type === 'long' ? op.start : op.date);
		if (d) { start = d; start.setHours(20, 0, 0, 0); }
	}
	if (!start) { Toast('Indiquez la date et l’heure du live (JJ/MM/AAAA HH:MM)', 'error'); return null; }
	const end = new Date(start.getTime() + Math.max(5, Number(ws.values.calDuration) || 60) * 60000);
	const b = OpcParseBrief(op.brief);
	const lines = [`${OpcMentionText(op)} · ${op.name}`];
	if (op.offer) lines.push(`Avantage : ${op.offer}`);
	if (op.code) lines.push(`Code : ${op.code}`);
	if (op.link) lines.push(`Lien : ${op.link}`);
	if (b.mention.length) lines.push('', 'À mentionner :', ...b.mention.map(x => `- ${x}`));
	if (b.avoid.length) lines.push('', 'À éviter :', ...b.avoid.map(x => `- ${x}`));
	if (b.deliverables.length) lines.push('', 'Livrables :', ...b.deliverables.map(d => `- ${d.title}${d.details ? ' : ' + d.details : ''}`));
	return { op, start, end, title: `Op commerciale · ${op.name}`, details: lines.join('\n') };
}

function Stamp(d) {
	const p = (v) => String(v).padStart(2, '0');
	return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
}

function IcsEscape(t) { return String(t).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); }

// Le téléchargement et l'ouverture d'onglet passent par la page de paramétrage (clic de l'utilisateur)
function HostWindow() { try { return window.parent && window.parent !== window ? window.parent : window; } catch (e) { return window; } }

window.DownloadIcs = function () {
	const ev = CalEvent();
	if (!ev) return;
	const ics = [
		'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Op commerciale//FR', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
		`UID:${ev.op.id}-${Stamp(ev.start)}@op-commerciale`,
		`DTSTAMP:${Stamp(new Date())}`,
		`DTSTART:${Stamp(ev.start)}`,
		`DTEND:${Stamp(ev.end)}`,
		`SUMMARY:${IcsEscape(ev.title)}`,
		`DESCRIPTION:${IcsEscape(ev.details)}`,
		'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', `DESCRIPTION:${IcsEscape(ev.title)}`, 'END:VALARM',
		'END:VEVENT', 'END:VCALENDAR'
	].join('\r\n');
	const host = HostWindow();
	const blob = new host.Blob([ics], { type: 'text/calendar;charset=utf-8' });
	const a = host.document.createElement('a');
	a.href = host.URL.createObjectURL(blob);
	a.download = `${ev.op.id}-${Stamp(ev.start).slice(0, 8)}.ics`;
	host.document.body.appendChild(a);
	a.click();
	setTimeout(() => { a.remove(); host.URL.revokeObjectURL(a.href); }, 1000);
	Toast('Événement téléchargé : ouvrez le fichier pour l’ajouter à votre agenda', 'ok');
};

window.OpenGoogleCalendar = function () {
	const ev = CalEvent();
	if (!ev) return;
	const url = new URL('https://calendar.google.com/calendar/render');
	url.searchParams.set('action', 'TEMPLATE');
	url.searchParams.set('text', ev.title);
	url.searchParams.set('dates', `${Stamp(ev.start)}/${Stamp(ev.end)}`);
	url.searchParams.set('details', ev.details);
	const opened = HostWindow().open(url.href, '_blank');
	if (!opened) { Toast('Le navigateur a bloqué l’ouverture de Google Agenda', 'error'); return; }
	try { opened.opener = null; } catch (e) { }
};

///////////////
// DÉMARRAGE //
///////////////

(async function Init() {
	try {
		ws = await WidgetSettings.load('settings/settings.json', (values) => {
			ApplySettings();
			ManageOps(values);
			ConnectStreamerBot(); // ne reconnecte que si l'adresse ou le port ont changé
		});
	} catch (e) {
		console.error('[Op commerciale] Réglages illisibles :', e);
		return;
	}

	ApplySettings();
	if (ws.demo) { ManageOps(ws.values); Render(true); }
	ConnectStreamerBot();
	setInterval(Tick, 1000);
})();
