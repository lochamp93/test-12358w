/*
 * maisons.js : outils partagés par les widgets « Chat des maisons » et « Sabliers » (overlays et dock).
 * Lecture de la variable Streamer.bot « maisons », connexion, collecte des événements Twitch
 * (récompense du Choixpeau, commande des points) et couleurs lisibles des maisons.
 */
const Maisons = (function () {
	'use strict';
	const VARIABLE = 'maisons';
	const IDS = ['gryffondor', 'serpentard', 'serdaigle', 'poufsouffle'];
	const NAMES = { gryffondor: 'Gryffondor', serpentard: 'Serpentard', serdaigle: 'Serdaigle', poufsouffle: 'Poufsouffle' };
	const BASE = document.currentScript.src.replace(/utils\/maisons\.js.*$/, '');

	const crest = (house) => `${BASE}resources/maisons/${house}.svg`;

	function parse(raw) {
		let d = raw;
		if (typeof raw === 'string') { try { d = JSON.parse(raw); } catch (e) { d = null; } }
		if (!d || typeof d !== 'object') return null;
		const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
		const points = obj(d.points);
		return {
			updated: Number(d.updated) || 0, config: obj(d.config), students: obj(d.students),
			points: Object.fromEntries(IDS.map(h => [h, Math.max(0, Number(points[h]) || 0)])),
			history: Array.isArray(d.history) ? d.history : [], lastSort: d.lastSort || null
		};
	}

	const empty = () => parse({});

	// Maison d'un viewer : identifiant Twitch d'abord, sinon pseudo (élève ajouté à la main dans le dock)
	function houseOf(state, userId, login) {
		if (!state) return '';
		const s = (userId && state.students[userId]) || state.students['login:' + String(login || '').toLowerCase()];
		return s && NAMES[s.house] ? s.house : '';
	}

	// ---------- Événements Twitch ----------

	// Message du chat (différentes formes selon la version de Streamer.bot)
	function chatMessage(d) {
		const u = d.user || {};
		const m = d.message && typeof d.message === 'object' ? d.message : {};
		const text = String(typeof d.text === 'string' ? d.text : (typeof d.message === 'string' ? d.message : (m.message || m.text || '')));
		const list = Array.isArray(u.badges) ? u.badges : (Array.isArray(m.badges) ? m.badges : []);
		const names = list.map(b => String((b && (b.name || b.setId)) || b || '').toLowerCase());
		const role = Number(u.role) || 1;
		let level = 10;
		if (role >= 2 || u.isVip || names.includes('vip')) level = 20;
		if (role >= 3 || u.isModerator || names.includes('moderator') || names.includes('lead_moderator')) level = 30;
		if (role >= 4 || u.isBroadcaster || names.includes('broadcaster')) level = 40;
		const login = String(u.login || m.username || d.userName || '').toLowerCase();
		return {
			id: String(d.messageId || m.msgId || m.id || d.msgId || ''),
			userId: String(u.id || m.userId || d.userId || ''),
			login, name: String(u.name || m.displayName || login), level, text,
			badges: list.map(b => String((b && (b.imageUrl || b.image || b.url)) || '')).filter(x => /^https:\/\//.test(x)),
			parts: Array.isArray(d.parts) ? d.parts : (Array.isArray(m.parts) ? m.parts : [])
		};
	}

	function redemption(d) {
		const u = d.user && typeof d.user === 'object' ? d.user : {};
		const r = d.reward && typeof d.reward === 'object' ? d.reward : {};
		const login = String(d.user_login || d.userLogin || u.login || d.userName || '').toLowerCase();
		return {
			title: String(r.title || r.name || d.rewardName || d.rewardTitle || d.title || '').trim(),
			rewardId: String(r.id || d.rewardId || d.reward_id || ''),
			id: String(d.id || d.redemptionId || d.redemption_id || ''),
			input: String(d.user_input || d.userInput || d.rawInput || d.input || '').trim(),
			login, name: String(d.user_name || d.displayName || u.name || login),
			userId: String(d.user_id || d.userId || u.id || '')
		};
	}

	const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

	/*
	 * Connexion à Streamer.bot.
	 * o : { host, port, getAction, publish: () => réglages à publier | null, passive, onState, onStatus, onChat, onReward, on }
	 *  passive : aperçu de la page de paramétrage, rien n'est envoyé à Streamer.bot
	 */
	function connect(o) {
		let connected = false, closed = false, state = null, timer = null;
		const send = (args) => (connected && !o.passive ? client.doAction({ name: o.getAction() }, args) : Promise.resolve(null))
			.catch(e => { console.error('[Maisons] Action impossible :', e); return null; });

		function setState(raw) {
			const next = parse(raw);
			if (closed || !next || (state && next.updated < state.updated)) return;
			state = next;
			o.onState(state);
			queuePublish();
		}
		async function refresh() {
			try {
				const r = await client.getGlobal(VARIABLE, true);
				if (r && r.status === 'ok' && r.variable && r.variable.value) { setState(r.variable.value); return; }
			} catch (e) { } // variable absente : Streamer.bot répond par une erreur
			if (closed) return;
			if (!state) { state = empty(); o.onState(state); }
			queuePublish();
		}
		// Les réglages utiles à l'action sont publiés quand ils diffèrent de ceux enregistrés
		function queuePublish() {
			if (o.passive || !o.publish) return;
			clearTimeout(timer);
			timer = setTimeout(() => {
				const cfg = o.publish();
				if (!connected || !state || !cfg) return;
				if (Object.keys(cfg).some(k => JSON.stringify(cfg[k]) !== JSON.stringify(state.config[k])))
					send({ mode: 'config', config: JSON.stringify(cfg) });
			}, 600);
		}

		const client = new StreamerbotClient({
			host: o.host, port: o.port,
			onConnect: () => { if (closed) return; connected = true; if (o.onStatus) o.onStatus(true); refresh(); },
			onDisconnect: () => { connected = false; if (!closed && o.onStatus) o.onStatus(false); }
		});
		client.on('General.Custom', ({ data }) => { if (data && data.source === VARIABLE) setState(data.data); });
		client.on('Twitch.ChatMessage', ({ data }) => {
			if (closed || !data) return;
			const msg = chatMessage(data);
			if (state && state.config.command && same(msg.text.trim().split(/\s+/)[0], state.config.command))
				send({ mode: 'command', msgId: 'cmd:' + msg.id, text: msg.text, by: msg.name, level: String(msg.level) });
			if (o.onChat) o.onChat(msg);
		});
		client.on('Twitch.RewardRedemption', ({ data }) => {
			if (closed || !data) return;
			const r = redemption(data);
			const wanted = (state && state.config.rewardName) || '';
			if (!wanted || !same(r.title, wanted)) return;
			send({
				mode: 'sort', msgId: 'rw:' + (r.id || r.login + ':' + r.input), rewardId: r.rewardId, redemptionId: r.id,
				userId: r.userId, login: r.login, name: r.name, input: r.input
			});
			if (o.onReward) o.onReward(r);
		});
		Object.entries(o.on || {}).forEach(([name, fn]) => client.on(name, ({ data }) => { if (!closed && data) fn(data); }));

		return {
			client, send, refresh, publish: queuePublish,
			get connected() { return connected; },
			close() { closed = true; clearTimeout(timer); try { client.disconnect(); } catch (e) { } }
		};
	}

	// ---------- Couleurs ----------

	function rgb(hex) {
		let h = String(hex || '').replace('#', '');
		if (h.length < 6) h = h.split('').map(c => c + c).join('');
		const n = parseInt(h.slice(0, 6), 16) || 0;
		return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
	}
	function hsl(hex) {
		const [r, g, b] = rgb(hex).map(v => v / 255);
		const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
		if (!d) return [0, 0, l];
		const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
		const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
		return [h / 6, s, l];
	}
	function hex(h, s, l) {
		const f = (n) => {
			const k = (n + h * 12) % 12;
			return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
		};
		return '#' + f(0) + f(8) + f(4);
	}
	function luminance(c) {
		const v = rgb(c).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
		return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
	}
	function contrast(a, b) {
		const x = luminance(a), y = luminance(b);
		return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
	}
	// Même teinte, éclaircie ou assombrie juste assez pour être lisible sur le fond donné
	function readable(color, bg, min) {
		if (contrast(color, bg) >= min) return color;
		let [h, s, l] = hsl(color);
		if (s > 0.15) s = Math.max(s, 0.62);
		const dir = luminance(bg) < 0.18 ? 1 : -1;
		for (l += dir * 0.02; l > 0 && l < 1; l += dir * 0.02) {
			const c = hex(h, s, l);
			if (contrast(c, bg) >= min) return c;
		}
		return dir > 0 ? '#ffffff' : '#000000';
	}

	// Couleurs des maisons lues dans les réglages du chat (id « gryffondorColor », « gryffondorColor2 »…)
	const colorsFrom = (values) => Object.fromEntries(IDS.map(h => [h, [values[h + 'Color'], values[h + 'Color2']]]));

	return { VARIABLE, IDS, NAMES, crest, parse, empty, houseOf, connect, readable, contrast, hsl, hex, colorsFrom };
})();
