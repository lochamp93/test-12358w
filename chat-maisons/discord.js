// Liste des élèves sur Discord : un message par maison, modifié à chaque changement.
// L'URL du webhook reste dans l'URL de l'overlay, elle n'est jamais envoyée à Streamer.bot.
const DiscordList = (function () {
	const ME = Math.random().toString(36).slice(2);
	const sent = {};          // dernier contenu envoyé par maison
	let busy = false, again = false, timer = null, creating = false;
	const wait = (ms) => new Promise(r => setTimeout(r, ms));

	function hook() {
		const m = /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/(\d+)\/([\w-]+)/i.exec(String(ws.values.webhook || '').trim());
		return m && !ws.demo ? { id: m[1], url: `https://discord.com/api/webhooks/${m[1]}/${m[2]}` } : null;
	}

	function payload(house) {
		const names = Object.values(state.students).filter(s => s.house === house).map(s => String(s.name || s.login))
			.sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
		let text = '', i = 0;
		for (; i < names.length; i++) {
			const next = (i ? ', ' : '') + names[i].replace(/([\\*_~`|>])/g, '\\$1');
			if (text.length + next.length > 4000) break; // limite Discord : 4096 caractères
			text += next;
		}
		if (i < names.length) text += ` et ${names.length - i} autres`;
		return JSON.stringify({
			allowed_mentions: { parse: [] },
			embeds: [{ title: `${Maisons.NAMES[house]} (${names.length})`, description: text || 'Aucun élève pour l’instant', color: parseInt(ws.values[house + 'Color'].replace('#', '').slice(0, 6), 16) || 0 }]
		});
	}

	async function request(url, method, body) {
		for (let i = 0; i < 4; i++) {
			const r = await fetch(url, { method, body, headers: { 'Content-Type': 'application/json' } });
			if (r.status !== 429) return r;
			const info = await r.json().catch(() => ({}));
			await wait((Number(info.retry_after) || 2) * 1000 + 200);
		}
		throw new Error('Discord limite les envois');
	}

	async function run() {
		const h = hook();
		if (!h || !state || !link || !link.connected || state.api < Maisons.API) return;
		const d = state.discord;
		if (d.ids && d.hook === h.id) {
			creating = false;
			for (const house of Maisons.IDS) {
				const body = payload(house);
				if (sent[house] === body) continue;
				const r = await request(`${h.url}/messages/${d.ids[house]}`, 'PATCH', body);
				if (r.status === 404) { link.send({ mode: 'discord', by: ME }); return; } // message effacé : la liste est recréée
				if (!r.ok) throw new Error('Discord a répondu ' + r.status);
				sent[house] = body;
			}
			return;
		}
		if (d.lockBy !== ME) { link.send({ mode: 'discord', by: ME }); setTimeout(sync, 35000); return; } // une autre page s'en charge peut-être
		if (creating) return;
		creating = true;
		try {
			const ids = {};
			for (const house of Maisons.IDS) {
				const body = payload(house);
				const r = await request(`${h.url}?wait=true`, 'POST', body);
				if (!r.ok) throw new Error('Discord a répondu ' + r.status);
				ids[house] = (await r.json()).id;
				sent[house] = body;
			}
			await link.send({ mode: 'discord', hook: h.id, ids: JSON.stringify(ids) });
		} catch (e) { creating = false; throw e; }
	}

	// Regroupe les changements rapprochés (plusieurs arrivées d'affilée)
	function sync() {
		if (!ws || !hook()) return;
		clearTimeout(timer);
		timer = setTimeout(async () => {
			if (busy) { again = true; return; }
			busy = true;
			try { await run(); } catch (e) { console.error('[Chat des maisons] Liste Discord :', e.message || e); timer = setTimeout(sync, 60000); }
			busy = false;
			if (again) { again = false; sync(); }
		}, 3000);
	}
	return { sync };
})();
