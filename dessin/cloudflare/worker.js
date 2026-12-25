/*
 * Hébergement des dessins (Cloudflare Workers + KV, offre gratuite).
 *
 * POST /            corps = image PNG, renvoie { url }
 * GET  /<id>.png    renvoie l'image
 *
 * Liaison KV à créer dans le Worker : nom de variable DESSINS.
 * Les dessins sont supprimés automatiquement au bout de 7 jours.
 */
const SITES = ['https://lochamp93.github.io'];	// pages autorisées à envoyer un dessin
const KEEP_DAYS = 7;
const MAX_BYTES = 2 * 1024 * 1024;	// 2 Mo
const MAX_PER_HOUR = 30;			// dessins par personne et par heure

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function randomId() {
	const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
	return Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => chars[n % 32]).join('');
}

// Adresse IP hachée : elle n'est jamais enregistrée en clair, et l'entrée expire au bout d'une heure
async function visitorKey(request) {
	const hour = Math.floor(Date.now() / 3600000);
	const text = `${request.headers.get('CF-Connecting-IP') || ''}|${hour}`;
	const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return 'limite:' + Array.from(new Uint8Array(hash).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function save(request, env, reply) {
	if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return reply({ error: 'Le dessin est trop lourd.' }, 413);
	const key = await visitorKey(request);
	const count = Number(await env.DESSINS.get(key)) || 0;
	if (count >= MAX_PER_HOUR) return reply({ error: 'Trop de dessins envoyés. Réessayez dans une heure.' }, 429);

	const body = await request.arrayBuffer();
	if (body.byteLength > MAX_BYTES) return reply({ error: 'Le dessin est trop lourd.' }, 413);
	const head = new Uint8Array(body.slice(0, 8));
	if (body.byteLength < 8 || !PNG.every((b, i) => head[i] === b)) return reply({ error: 'Seules les images PNG sont acceptées.' }, 415);

	const id = randomId();
	await env.DESSINS.put('dessin:' + id, body, { expirationTtl: KEEP_DAYS * 86400 });
	await env.DESSINS.put(key, String(count + 1), { expirationTtl: 3600 });
	return reply({ url: `${new URL(request.url).origin}/${id}.png` }, 201);
}

export default {
	async fetch(request, env) {
		const origin = request.headers.get('Origin') || '';
		const allowed = SITES.includes(origin);
		const cors = allowed ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {};
		const reply = (data, status) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
		const { pathname } = new URL(request.url);

		if (request.method === 'OPTIONS')
			return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' } });

		if (request.method === 'POST' && pathname === '/') {
			if (!allowed) return reply({ error: 'Envoi non autorisé depuis ce site.' }, 403);
			// Dépassement du quota gratuit de la journée : KV renvoie une erreur
			try { return await save(request, env, reply); }
			catch (e) { return reply({ error: 'L’hébergement des dessins est indisponible pour le moment.' }, 503); }
		}

		const match = pathname.match(/^\/([a-z0-9]{12})\.png$/);
		if (match && (request.method === 'GET' || request.method === 'HEAD')) {
			const image = await env.DESSINS.get('dessin:' + match[1], 'arrayBuffer');
			if (image) return new Response(request.method === 'HEAD' ? null : image, {
				headers: {
					'Content-Type': 'image/png',
					'Cache-Control': 'public, max-age=86400',
					'Access-Control-Allow-Origin': '*',
					'X-Content-Type-Options': 'nosniff',
				},
			});
		}
		return new Response('Dessin introuvable', { status: 404 });
	},
};
