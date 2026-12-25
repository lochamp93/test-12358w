// Sabliers : dessin du décor en pierre et des sabliers (gemmes comprises)

// Générateur pseudo-aléatoire fixe : les gemmes gardent toujours la même place
function Seeded(seed) {
	return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

// ---------- Décor en pierre (SVG) ----------

// Une rangée de « cols » niches
function StoneSVG(height, cols) {
	const W = 72 + cols * 232;
	const arch = (x, w, top, bottom) => // niche à arc brisé
		`M${x} ${bottom} V${top + 92} C${x} ${top + 45} ${x + w * .28} ${top + 14} ${x + w / 2} ${top} C${x + w * .72} ${top + 14} ${x + w} ${top + 45} ${x + w} ${top + 92} V${bottom} Z`;
	let niches = '', columns = '';
	for (let i = 0; i < cols; i++) {
		const x = 48 + i * 232, w = 208;
		niches += `<path d="${arch(x - 9, w + 18, 58, 628)}" fill="url(#edge)"/><path d="${arch(x, w, 70, 628)}" fill="url(#niche)"/>
			<path d="${arch(x, w, 70, 628)}" fill="none" stroke="#120e0b" stroke-opacity=".6" stroke-width="3"/>
			<circle cx="${x + w + 12}" cy="74" r="${i < cols - 1 ? 15 : 0}" fill="url(#edge)"/><circle cx="${x + w + 12}" cy="74" r="${i < cols - 1 ? 8 : 0}" fill="#2a231d"/>`;
	}
	for (let i = 0; i <= cols; i++) {
		const x = 24 + i * 232 + (i === 0 ? 4 : i === cols ? -4 : 0);
		columns += `<rect x="${x + 3}" y="176" width="18" height="430" fill="url(#column)"/>
			<path d="M${x - 3} 160 h30 l-6 18 h-18 z" fill="url(#edge)"/><path d="M${x + 1} 604 h22 l5 24 h-32 z" fill="url(#edge)"/>`;
	}
	let teeth = '';
	for (let x = 22; x < W - 25; x += 28) teeth += `<rect x="${x}" y="27" width="15" height="11" rx="1" fill="#5d5144"/>`;
	return `<svg viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" aria-hidden="true">
		<defs>
			<linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7d6d5a"/><stop offset=".55" stop-color="#5f5244"/><stop offset="1" stop-color="#483d33"/></linearGradient>
			<linearGradient id="edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a89478"/><stop offset="1" stop-color="#594c3e"/></linearGradient>
			<linearGradient id="column" x1="0" x2="1"><stop offset="0" stop-color="#4a3f34"/><stop offset=".35" stop-color="#b09b7e"/><stop offset="1" stop-color="#3f352b"/></linearGradient>
			<radialGradient id="niche" cx=".5" cy=".55" r=".75"><stop offset="0" stop-color="#4b3b2c"/><stop offset=".6" stop-color="#261d16"/><stop offset="1" stop-color="#14100c"/></radialGradient>
			<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".045 .07" numOctaves="4" seed="4"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .9 .5 0 0 -.52"/><feComposite in2="SourceGraphic" operator="in"/></filter>
		</defs>
		<rect x="8" y="22" width="${W - 16}" height="${height - 30}" rx="4" fill="url(#wall)"/>
		${teeth}
		<rect x="0" y="0" width="${W}" height="26" rx="3" fill="url(#edge)"/>
		<rect x="8" y="22" width="${W - 16}" height="${height - 30}" fill="#000" filter="url(#grain)" opacity=".55"/>
		${niches}${columns}
		<rect x="0" y="626" width="${W}" height="20" rx="2" fill="url(#edge)"/><rect x="0" y="645" width="${W}" height="5" fill="#000" opacity=".35"/>
		<rect x="0" y="${height - 14}" width="${W}" height="14" rx="2" fill="#6d5e4d"/>
	</svg>`;
}

const CROWN = '<svg viewBox="0 0 64 44" aria-hidden="true"><defs><linearGradient id="or" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a0"/><stop offset=".5" stop-color="#e9b93c"/><stop offset="1" stop-color="#a8751a"/></linearGradient></defs><path d="M6 36 L3 12 L18 23 L32 4 L46 23 L61 12 L58 36 Z" fill="url(#or)" stroke="#6e4a0d" stroke-width="2" stroke-linejoin="round"/><rect x="6" y="35" width="52" height="7" rx="2" fill="url(#or)" stroke="#6e4a0d" stroke-width="2"/><circle cx="3" cy="11" r="3" fill="#ffe9a0"/><circle cx="32" cy="4" r="3.6" fill="#ffe9a0"/><circle cx="61" cy="11" r="3" fill="#ffe9a0"/></svg>';

// ---------- Sablier (canvas) ----------

const GLASS = { w: 190, h: 520, half: 236, radius: 70, neck: 8, gem: 7.2 };

// Demi-largeur intérieure du verre à la distance t du col (0 : col, 1 : extrémité)
function GlassWidth(t) {
	const { radius, neck } = GLASS;
	if (t <= 0) return neck;
	if (t >= 1) return 0;
	if (t > 0.66) return radius * Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.66) / 0.34, 2)));
	const k = t / 0.66;
	return neck + (radius - neck) * Math.pow(k * k * (3 - 2 * k), 0.8);
}

// Emplacements des gemmes entre deux hauteurs du bulbe, rangés du plus profond au plus haut
function PackGems(from, to, seed) {
	const rnd = Seeded(seed), r = GLASS.gem, out = [];
	const step = (r * 1.5) / GLASS.half * (to > from ? 1 : -1);
	let odd = false;
	for (let t = from; step > 0 ? t <= to : t >= to; t += step) {
		const w = GlassWidth(t) - r * 0.95;
		const row = [];
		if (w <= 0) row.push(0);
		else {
			const n = Math.max(1, Math.floor((2 * w) / (r * 1.72)) + (odd ? 0 : 1));
			for (let i = 0; i < n; i++) row.push(n === 1 ? 0 : -w + (2 * w * i) / (n - 1));
		}
		row.map(x => ({ x: x + (row.length > 1 ? (rnd() - 0.5) * 3 : 0), t: t + (rnd() - 0.5) * 0.012, a: rnd() * 6.28, v: Math.floor(rnd() * 6), k: rnd() }))
			.sort((p, q) => p.k - q.k).forEach(g => out.push(g));
		odd = !odd;
	}
	return out;
}
const LOWER = PackGems(0.965, 0.26, 11);
const UPPER = PackGems(0.07, 0.83, 29);

// Gemmes taillées : 6 variantes par maison, dessinées une seule fois
function GemSprites(color, scale) {
	const [h, s] = Maisons.hsl(color);
	const sat = s < 0.12 ? s : Math.max(s, 0.78);
	const size = GLASS.gem * 2.5;
	return Array.from({ length: 6 }, (_, v) => {
		const c = document.createElement('canvas');
		c.width = c.height = Math.ceil(size * scale);
		const x = c.getContext('2d');
		x.scale(scale, scale);
		x.translate(size / 2, size / 2);
		const n = 5 + (v % 3), R = GLASS.gem * (0.98 + (v % 2) * 0.14), base = 0.36 + v * 0.045;
		const p = Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 6.283 + v) * R, Math.sin((i / n) * 6.283 + v) * R]);
		for (let i = 0; i < n; i++) { // facettes, plus claires en haut à gauche
			const a = p[i], b = p[(i + 1) % n];
			const light = -((a[0] + b[0]) * 0.5 + (a[1] + b[1]) * 0.8) / (R * 2);
			x.beginPath(); x.moveTo(0, 0); x.lineTo(...a); x.lineTo(...b); x.closePath();
			x.fillStyle = x.strokeStyle = Maisons.hex(h, sat, Math.max(0.14, Math.min(0.85, base + light * 0.34)));
			x.lineWidth = 0.5; x.fill(); x.stroke();
		}
		x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a * 0.5, b * 0.5) : x.moveTo(a * 0.5, b * 0.5))); x.closePath();
		x.fillStyle = Maisons.hex(h, sat, Math.min(0.86, base + 0.17)); x.fill();
		x.beginPath(); x.arc(-R * 0.28, -R * 0.36, R * 0.16, 0, 7); x.fillStyle = 'rgba(255,255,255,.85)'; x.fill();
		return c;
	});
}

class Hourglass {
	constructor(canvas) {
		this.canvas = canvas;
		this.ctx = canvas.getContext('2d');
		this.scale = 0;
		this.target = 0;    // nombre de gemmes voulu en bas
		this.count = 0;     // gemmes en bas, en comptant celles qui tombent
		this.flying = [];
		this.wait = 0;
		this.raf = 0;
	}

	setLook(color, scale) {
		if (this.color === color && this.scale === scale) return;
		this.color = color;
		this.scale = scale;
		this.canvas.width = Math.round(GLASS.w * scale);
		this.canvas.height = Math.round(GLASS.h * scale);
		this.sprites = GemSprites(color, scale);
		this.draw();
	}

	// Part du sablier déjà gagnée (0 à 1)
	setFill(fraction, animated) {
		let n = Math.round(Math.max(0, Math.min(1, fraction)) * LOWER.length);
		if (fraction > 0 && n === 0) n = 1; // au moins une gemme dès le premier point
		this.target = n;
		if (!animated) { this.count = n; this.flying = []; this.draw(); return; }
		this.interval = Math.min(70, 2600 / Math.max(1, Math.abs(n - this.count)));
		if (!this.raf && n !== this.count) { this.last = performance.now(); this.wait = 0; this.raf = requestAnimationFrame(t => this.tick(t)); }
	}

	tick(now) {
		const dt = Math.min(60, now - this.last);
		this.last = now;
		this.wait -= dt;
		while (this.wait <= 0 && this.count !== this.target) {
			const down = this.target > this.count;
			if (!down) this.count--;
			this.flying.push({ down, slot: LOWER[this.count], p: 0, spin: Math.random() * 8 - 4 });
			if (down) this.count++;
			this.wait += this.interval;
		}
		// Chute du col jusqu'à la place de la gemme, ou remontée jusqu'au col
		this.flying.forEach(f => { f.p += dt / (f.down ? 220 + 400 * f.slot.t : 420); });
		this.flying = this.flying.filter(f => f.p < 1);
		this.draw();
		this.raf = this.flying.length || this.count !== this.target ? requestAnimationFrame(t => this.tick(t)) : 0;
		if (!this.raf) this.draw();
	}

	gem(slot, x, y, angle) {
		const c = this.ctx, img = this.sprites[slot.v], size = img.width / this.scale;
		c.save(); c.translate(x, y); c.rotate(angle); c.drawImage(img, -size / 2, -size / 2, size, size); c.restore();
	}

	outline(grow) {
		const c = this.ctx, { half } = GLASS;
		c.beginPath();
		for (let i = -60; i <= 60; i++) { const t = i / 60; c.lineTo(GlassWidth(Math.abs(t)) + (Math.abs(t) < 1 ? grow : 0), t * (half + grow)); }
		for (let i = 60; i >= -60; i--) { const t = i / 60; c.lineTo(-GlassWidth(Math.abs(t)) - (Math.abs(t) < 1 ? grow : 0), t * (half + grow)); }
		c.closePath();
	}

	draw() {
		if (!this.sprites) return;
		const c = this.ctx, { w, h, half, radius } = GLASS;
		c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
		c.clearRect(0, 0, w, h);
		c.translate(w / 2, h / 2);

		// Verre (arrière)
		this.outline(4);
		const back = c.createLinearGradient(-radius, 0, radius, 0);
		back.addColorStop(0, 'rgba(255,255,255,.20)'); back.addColorStop(.3, 'rgba(210,225,235,.07)'); back.addColorStop(.75, 'rgba(210,225,235,.05)'); back.addColorStop(1, 'rgba(255,255,255,.16)');
		c.fillStyle = back; c.fill();

		// Gemmes
		c.save();
		this.outline(1); c.clip();
		const rising = this.flying.filter(f => !f.down).length;
		const falling = this.flying.length - rising;
		const up = Math.round(UPPER.length * (1 - (this.count + rising) / LOWER.length));
		for (let i = up - 1; i >= 0; i--) this.gem(UPPER[i], UPPER[i].x, -UPPER[i].t * half, UPPER[i].a);
		for (let i = 0; i < this.count - falling; i++) this.gem(LOWER[i], LOWER[i].x, LOWER[i].t * half, LOWER[i].a);
		this.flying.forEach(f => {
			const end = f.slot.t * half;
			const y = f.down ? end * f.p * f.p : end * (1 - f.p * (2 - f.p));
			const k = f.down ? Math.pow(f.p, 1.5) : Math.pow(1 - f.p, 1.5);
			this.gem(f.slot, f.slot.x * k, y, f.slot.a + (f.down ? 1 - f.p : f.p) * f.spin);
		});
		// Volume : bords assombris
		const shade = c.createLinearGradient(-radius, 0, radius, 0);
		shade.addColorStop(0, 'rgba(0,0,0,.42)'); shade.addColorStop(.25, 'rgba(0,0,0,0)'); shade.addColorStop(.7, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.5)');
		c.globalCompositeOperation = 'source-atop';
		c.fillStyle = shade; c.fillRect(-w / 2, -h / 2, w, h);
		c.restore();

		// Verre (avant) : contour et reflets
		this.outline(4);
		c.strokeStyle = 'rgba(235,242,248,.62)'; c.lineWidth = 2.2; c.stroke();
		c.lineCap = 'round';
		[-1, 1].forEach(s => {
			c.beginPath();
			for (let t = .46; t <= .84; t += .02) c.lineTo(-GlassWidth(t) * .76, s * t * half);
			c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 6; c.stroke();
			c.beginPath();
			for (let t = .5; t <= .7; t += .02) c.lineTo(GlassWidth(t) * .84, s * t * half);
			c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = 3; c.stroke();
		});

		// Montures en bronze : col et extrémités
		const metal = (y, rw, rh) => {
			const g = c.createLinearGradient(-rw, 0, rw, 0);
			g.addColorStop(0, '#4b3115'); g.addColorStop(.28, '#e6c17a'); g.addColorStop(.5, '#a87632'); g.addColorStop(.8, '#6d481c'); g.addColorStop(1, '#2f1d0b');
			c.fillStyle = g; c.strokeStyle = 'rgba(25,14,4,.8)'; c.lineWidth = 1.2;
			c.beginPath(); c.roundRect(-rw, y - rh / 2, rw * 2, rh, rh / 2.4); c.fill(); c.stroke();
		};
		metal(0, 30, 13); metal(-11, 23, 9); metal(11, 23, 9);
		[-1, 1].forEach(s => { metal(s * (half + 1), 32, 11); metal(s * (half + 10), 18, 9); metal(s * (half + 18), 8, 8); });
	}
}

// Couleurs des blasons : fond, liseré et dessin
const CREST_COLORS = {
	gryffondor: { back: '#8c0007', edge: '#de554b', icon: '#feb447' },
	serpentard: { back: '#095d67', edge: '#086c5c', icon: '#d3e9f5' },
	serdaigle: { back: '#06227b', edge: '#265caa', icon: '#f1ba8c' },
	poufsouffle: { back: '#ffd600', edge: '#fcb542', icon: '#212028' }
};
