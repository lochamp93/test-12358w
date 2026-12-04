// Op commerciale : fonctions partagées par l'overlay et le dock

const OPC_VARIABLE = 'opCommerciale';   // variable globale Streamer.bot (même nom que dans l'action)
const OPC_SOURCE = 'op-commerciale';    // source des événements diffusés par l'action
const OPC_MAX = 6;

const OPC_MENTIONS = {
	collab: 'Collaboration commerciale',
	pub: 'Publicité',
	gift: 'Produit offert'
};

function ParseOpc(raw) {
	if (!raw) return null;
	try {
		const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
		if (!data || typeof data !== 'object') return null;
		data.config = data.config || {};
		data.config.ops = Array.isArray(data.config.ops) ? data.config.ops : [];
		data.done = data.done || {};
		data.checks = data.checks || {};
		data.request = data.request || { n: 0 };
		return data;
	} catch (e) {
		return null;
	}
}

// Identifiant stable d'une opération : son nom, sans accents ni espaces
function OpcId(name) {
	return String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
		.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'operation';
}

// Opérations définies dans les réglages de l'overlay (op1Name, op1Code…)
function OpcOpsFromValues(v) {
	const count = Math.max(0, Math.min(OPC_MAX, parseInt(v.opCount, 10) || 0));
	const ops = [];
	const ids = {};
	for (let n = 1; n <= count; n++) {
		const p = `op${n}`;
		const name = String(v[`${p}Name`] || '').trim();
		let id = OpcId(name || `operation-${n}`);
		if (ids[id]) id = `${id}-${n}`; // deux opérations du même nom
		ids[id] = true;
		ops.push({
			n,
			id,
			name: name || `Opération ${n}`,
			logo: String(v[`${p}Logo`] || '').trim(),
			color: /^#[0-9a-f]{6}$/i.test(String(v[`${p}Color`] || '')) ? v[`${p}Color`] : '#0A84FF',
			mention: v[`${p}Mention`] || 'collab',
			mentionText: String(v[`${p}MentionText`] || '').trim(),
			type: v[`${p}Type`] === 'long' ? 'long' : 'once',
			date: String(v[`${p}Date`] || '').trim(),
			start: String(v[`${p}Start`] || '').trim(),
			end: String(v[`${p}End`] || '').trim(),
			count: Number(v[`${p}Count`]) || 1,
			code: String(v[`${p}Code`] || '').trim(),
			offer: String(v[`${p}Offer`] || '').trim(),
			link: String(v[`${p}Link`] || '').trim(),
			qr: v[`${p}Qr`] !== false,
			banner: String(v[`${p}Banner`] || '').trim(),
			brief: String(v[`${p}Brief`] || '')
		});
	}
	return ops;
}

function OpcMentionText(op) {
	if (!op) return '';
	if (op.mention === 'custom') return op.mentionText || OPC_MENTIONS.collab;
	return OPC_MENTIONS[op.mention] || OPC_MENTIONS.collab;
}

// « JJ/MM/AAAA » (ou JJ-MM-AAAA, JJ.MM.AAAA, AAAA-MM-JJ) : date locale à minuit, sinon null
function OpcParseDate(text) {
	const t = String(text || '').trim();
	let m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/.exec(t);
	if (m) {
		let y = Number(m[3]);
		if (y < 100) y += 2000;
		const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
		return isNaN(d) ? null : d;
	}
	m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
	if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
	return null;
}

// « JJ/MM/AAAA HH:MM » : date et heure locales, sinon null
function OpcParseDateTime(text) {
	const d = OpcParseDate(text);
	if (!d) return null;
	const m = /(\d{1,2})[:hH](\d{2})?\s*$/.exec(String(text).trim().replace(/^\S+\s*/, ''));
	if (m) d.setHours(Number(m[1]), Number(m[2] || 0), 0, 0);
	return d;
}

function OpcDay(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(); }

// Opération en cours ce jour-là (sans date : toujours proposée)
function OpcIsCurrent(op, now = new Date()) {
	const today = OpcDay(now);
	if (op.type === 'long') {
		const s = OpcParseDate(op.start), e = OpcParseDate(op.end);
		if (s && OpcDay(s) > today) return false;
		if (e && OpcDay(e) < today) return false;
		return true;
	}
	const d = OpcParseDate(op.date);
	return !d || OpcDay(d) === today;
}

// Courte description de l'opération (dock, page de paramétrage)
function OpcSummary(op, done) {
	if (op.type === 'long') {
		const e = OpcParseDate(op.end);
		const k = Math.min(Number(done) || 0, op.count);
		const parts = ['Long terme', `${k} intégration${k > 1 ? 's' : ''} sur ${op.count}`];
		if (e) parts.push(`jusqu’au ${e.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`);
		return parts.join(' · ');
	}
	const d = OpcParseDate(op.date);
	if (!d) return 'Ponctuelle';
	return OpcDay(d) === OpcDay(new Date()) ? 'Ponctuelle · aujourd’hui' : `Ponctuelle · ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`;
}

// Variables des messages : {marque}, {code}, {avantage}, {lien}, {mention}
function OpcFormat(template, op) {
	return String(template || '')
		.replace(/\{marque\}/gi, op.name || '')
		.replace(/\{code\}/gi, op.code || '')
		.replace(/\{avantage\}/gi, op.offer || '')
		.replace(/\{lien\}/gi, op.link || '')
		.replace(/\{mention\}/gi, OpcMentionText(op))
		.replace(/\s+/g, ' ')
		.replace(/\s+([,.])/g, '$1')
		.trim();
}

// Brief au format du prompt : sections « # À mentionner », « # À éviter », « # Livrables »
// (tolérant : titres avec ou sans #, gras, deux-points ; puces -, *, • ou numéros)
function OpcParseBrief(text) {
	const out = { mention: [], avoid: [], deliverables: [] };
	let section = null;
	String(text || '').split(/\r?\n/).forEach(raw => {
		let line = raw.trim();
		if (!line) return;
		const plain = line.replace(/^#+\s*/, '').replace(/[*_]/g, '').replace(/:$/, '').trim();
		const key = plain.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
		const isTitle = /^#/.test(line) || (!/^([-*•]|\d+[.)])\s/.test(line) && plain.length < 40);
		if (isTitle && /mentionner|a dire|points? cles?/.test(key)) { section = 'mention'; return; }
		if (isTitle && /eviter|interdit|ne pas/.test(key)) { section = 'avoid'; return; }
		if (isTitle && /livrable|contenus? a produire/.test(key)) { section = 'deliverables'; return; }
		if (!section) return;
		line = line.replace(/^([-*•]|\d+[.)])\s*/, '').replace(/\*\*/g, '').trim();
		if (!line || /^rien de particulier/i.test(line)) return;
		if (section === 'deliverables') {
			const parts = line.split('|').map(s => s.trim()).filter(Boolean);
			out.deliverables.push({ title: parts[0] || line, details: parts.slice(1).join(' · ') });
		} else out[section].push(line);
	});
	return out;
}

// Couleur hexadécimale en entier (embeds Discord)
function OpcColorInt(hex) {
	const h = String(hex || '').replace('#', '');
	return /^[0-9a-f]{6}$/i.test(h) ? parseInt(h, 16) : 0x0A84FF;
}

// Initiale de la marque (logo absent)
function OpcInitial(name) {
	const t = String(name || '').trim();
	return t ? t[0].toUpperCase() : '?';
}

// Opération visée par la commande du chat : celle du segment en cours, sinon la première en cours ce jour-là
function OpcTargetOp(cfg, state) {
	const ops = (cfg && cfg.ops) || [];
	const seg = state && state.segment;
	if (seg) {
		const op = ops.find(o => o.id === seg.opId);
		if (op) return op;
	}
	return ops.find(o => OpcIsCurrent(o)) || null;
}

// Commande du chat (ex. !code) : transmise à l'action, qui répond et ignore les doublons
// (l'overlay et le dock écoutent tous les deux le chat)
const OpcChat = (function () {
	let client = null;

	function firstWord(text) { return String(text || '').trim().split(/\s+/)[0].toLowerCase(); }

	function handle(o, platform, id, text) {
		const cfg = o.getConfig();
		if (!cfg || !cfg.chatCommand) return;
		if (firstWord(text) !== String(cfg.chatCommand).trim().toLowerCase()) return;
		const op = OpcTargetOp(cfg, o.getState());
		if (!op) return;
		const reply = OpcFormat(cfg.chatReply, op);
		o.send({ mode: 'command', text: reply, msgId: `cmd:${platform}:${id || (firstWord(text) + Math.floor(Date.now() / 3000))}` });
	}

	return {
		start(o) {
			if (client === o.sbClient) return; // nouvelle connexion : on écoute le nouveau client
			client = o.sbClient;
			o.sbClient.on('Twitch.ChatMessage', ({ data }) => {
				const d = data || {};
				const m = typeof d.message === 'object' && d.message ? d.message : {};
				const text = typeof d.text === 'string' ? d.text : (typeof d.message === 'string' ? d.message : (m.message || m.text || ''));
				handle(o, 'twitch', String(d.messageId || m.msgId || m.id || d.msgId || ''), text);
			});
			o.sbClient.on('YouTube.Message', ({ data }) => {
				const d = data || {};
				const text = typeof d.message === 'string' ? d.message : (d.text || (d.message && d.message.message) || '');
				handle(o, 'youtube', String(d.eventId || d.messageId || d.id || ''), text);
			});
		}
	};
})();
