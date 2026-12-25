// =====================================================================
//  Maisons | Gérer : action Streamer.bot (sous-action « Execute C# Code »)
//  Commune aux widgets « Chat des maisons » et « Sabliers » (overlays et dock).
//  Répartition des viewers dans les maisons (une seule fois par personne) et points des maisons.
//  Tout est gardé dans une variable globale persistante (JSON).
//
//  Aucun déclencheur obligatoire : les overlays et le dock écoutent les rachats de points de
//  chaîne et le chat, puis appellent cette action (les doublons sont ignorés grâce à msgId).
//  Facultatif : un déclencheur Twitch > Channel Reward > Reward Redemption sur la récompense
//  du Choixpeau, pour que la répartition marche même quand OBS est fermé.
//
//  Remboursement : Twitch ne l'autorise que si la récompense a été créée DEPUIS Streamer.bot
//  et si l'option « Skip queue » de la récompense est désactivée.
//
//  Arguments :
//    mode : config | sort | command | points | assign | remove | undo | resetPoints | resetStudents
//    msgId : identifiant de l'événement (anti-doublon)
//    config : JSON des réglages publiés par les overlays (mode config)
//    userId, login, name, input, rewardId, redemptionId : rachat (mode sort)
//    text, by, level : commande du chat, auteur, niveau 10 à 40 (mode command)
//    house, amount, by, userId (facultatif) : points (mode points)
//    userId, login, name, house : corriger la maison d'un viewer (mode assign, remove)
// =====================================================================
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

public class CPHInline
{
	const string VARIABLE = "maisons"; // même nom que dans les overlays et le dock
	const int MAX_POINTS = 100000;     // limite d'un seul ajout ou retrait
	const int MAX_HISTORIQUE = 30;

	static readonly string[] MAISONS = { "gryffondor", "serpentard", "serdaigle", "poufsouffle" };
	static readonly string[] NOMS = { "Gryffondor", "Serpentard", "Serdaigle", "Poufsouffle" };
	static readonly string[] ANGLAIS = { "gryffindor", "slytherin", "ravenclaw", "hufflepuff" };
	static readonly string[] HASARD = { "hasard", "choixpeau", "aleatoire", "random" };

	static readonly object verrou = new object();
	static readonly Random alea = new Random();
	static readonly List<string> traites = new List<string>();

	public bool Execute()
	{
		// Lancée par un déclencheur « Reward Redemption » (facultatif)
		if (Arg("mode") == "" && Arg("rewardId") != "" && Arg("redemptionId") != "")
		{
			args["mode"] = "sort";
			args["msgId"] = "rw:" + Arg("redemptionId");
			args["login"] = Arg("userName");
			args["name"] = Arg("user");
			args["input"] = Arg("rawInput") != "" ? Arg("rawInput") : Arg("userInput");
		}
		lock (verrou)
		{
			string msgId = Arg("msgId").Trim();
			if (msgId != "")
			{
				if (traites.Contains(msgId)) return true; // doublon ignoré
				traites.Add(msgId);
				while (traites.Count > 500) traites.RemoveAt(0);
			}
			try { return Executer(); }
			catch (Exception e)
			{
				CPH.LogError("[Maisons] " + e.Message + "\n" + e.StackTrace);
				return false;
			}
		}
	}

	bool Executer()
	{
		string mode = Arg("mode").Trim().ToLowerInvariant();
		JObject data = Charger();
		JObject cfg = (JObject)data["config"];

		switch (mode)
		{
			case "config":
			{
				JObject partiel = JObject.Parse(Arg("config"));
				foreach (JProperty p in partiel.Properties())
					if (ConfigParDefaut()[p.Name] != null) cfg[p.Name] = p.Value;
				Sauver(data, "config");
				return true;
			}
			case "sort": return Repartir(data, cfg);
			case "command": return Commande(data, cfg);
			case "points":
			{
				int i = Array.IndexOf(MAISONS, Arg("house"));
				int montant;
				if (i < 0 || !LireEntier(Arg("amount"), out montant)) return false;
				Points(data, cfg, i, montant, Arg("by"), Arg("name"));
				return true;
			}
			case "assign":
			{
				int i = Array.IndexOf(MAISONS, Arg("house"));
				string login = Arg("login").Trim().TrimStart('@').ToLowerInvariant();
				if (i < 0 || login == "") return false;
				Inscrire(data, Arg("userId"), login, Arg("name") != "" ? Arg("name") : login, i);
				Sauver(data, "assign");
				return true;
			}
			case "remove":
			{
				string cle = CleEleve(data, Arg("userId"), Arg("login"));
				if (cle != null) ((JObject)data["students"]).Remove(cle);
				Sauver(data, "remove");
				return true;
			}
			case "undo":
			{
				JArray h = (JArray)data["history"];
				if (h.Count == 0) return true;
				JObject dernier = (JObject)h[0];
				h.RemoveAt(0);
				string maison = dernier.Value<string>("house");
				JObject pts = (JObject)data["points"];
				pts[maison] = Math.Max(0, pts.Value<int>(maison) - dernier.Value<int>("delta"));
				Sauver(data, "undo");
				return true;
			}
			case "resetpoints":
			{
				data["points"] = PointsAZero();
				data["history"] = new JArray();
				Sauver(data, "resetPoints");
				return true;
			}
			case "resetstudents":
			{
				data["students"] = new JObject();
				Sauver(data, "resetStudents");
				return true;
			}
		}
		CPH.LogWarn("[Maisons] Mode inconnu : « " + mode + " »");
		return false;
	}

	// ---------- Choixpeau ----------

	bool Repartir(JObject data, JObject cfg)
	{
		string login = Arg("login").Trim().ToLowerInvariant();
		string nom = Arg("name") != "" ? Arg("name") : login;
		if (login == "") return false;

		string cle = CleEleve(data, Arg("userId"), login);
		if (cle != null)
		{
			int deja = Array.IndexOf(MAISONS, data["students"][cle].Value<string>("house"));
			Repondre(cfg, "@" + nom + " tu es déjà à " + NOMS[deja] + ", le Choixpeau ne change pas d'avis." + Rembourser(cfg));
			return true;
		}

		int maison = TrouverMaison(Arg("input"));
		if (maison == -1 && cfg.Value<bool>("random") && ContientHasard(Arg("input"))) maison = alea.Next(MAISONS.Length);
		if (maison < 0)
		{
			Repondre(cfg, "@" + nom + " le Choixpeau n'a pas compris. Les maisons : Gryffondor, Serpentard, Serdaigle ou Poufsouffle." + Rembourser(cfg));
			return true;
		}

		Inscrire(data, Arg("userId"), login, nom, maison);
		long n = ((data["lastSort"] as JObject) != null ? data["lastSort"].Value<long>("n") : 0) + 1;
		data["lastSort"] = new JObject { ["n"] = n, ["name"] = nom, ["login"] = login, ["house"] = MAISONS[maison], ["at"] = Maintenant() };
		Sauver(data, "sort");
		if (Arg("rewardId") != "" && Arg("redemptionId") != "")
		{
			try { CPH.TwitchRedemptionFulfill(Arg("rewardId"), Arg("redemptionId")); } catch (Exception) { }
		}
		Repondre(cfg, "Le Choixpeau envoie @" + nom + " à " + NOMS[maison] + " !");
		return true;
	}

	// Rend les points de chaîne ; renvoie la fin de phrase à écrire dans le chat
	string Rembourser(JObject cfg)
	{
		if (!cfg.Value<bool>("refund") || Arg("rewardId") == "" || Arg("redemptionId") == "") return "";
		bool ok = false;
		try { ok = CPH.TwitchRedemptionCancel(Arg("rewardId"), Arg("redemptionId")); } catch (Exception) { }
		if (!ok) CPH.LogWarn("[Maisons] Remboursement refusé par Twitch : la récompense doit être créée depuis Streamer.bot, sans « Skip queue ».");
		return ok ? " Tes points sont remboursés." : "";
	}

	void Repondre(JObject cfg, string texte) { if (cfg.Value<bool>("reply")) Ecrire(texte); }

	void Ecrire(string texte)
	{
		try { CPH.SendMessage(texte, true); } catch (Exception e) { CPH.LogWarn("[Maisons] Chat : " + e.Message); }
	}

	void Inscrire(JObject data, string userId, string login, string nom, int maison)
	{
		string ancienne = CleEleve(data, userId, login);
		JObject eleves = (JObject)data["students"];
		if (ancienne != null)
		{
			// Correction depuis le dock par pseudo : on garde l'identifiant Twitch déjà connu
			if (userId == "" && !ancienne.StartsWith("login:")) userId = ancienne;
			eleves.Remove(ancienne);
		}
		eleves[userId != "" ? userId : "login:" + login] =
			new JObject { ["login"] = login, ["name"] = nom, ["house"] = MAISONS[maison], ["at"] = Maintenant() };
	}

	// Identifiant Twitch d'abord (résiste aux changements de pseudo), sinon pseudo
	string CleEleve(JObject data, string userId, string login)
	{
		JObject eleves = (JObject)data["students"];
		if (!string.IsNullOrEmpty(userId) && eleves[userId] != null) return userId;
		login = (login ?? "").Trim().TrimStart('@').ToLowerInvariant();
		if (login == "") return null;
		foreach (JProperty p in eleves.Properties())
		{
			// Fiche liée à un autre identifiant Twitch : le pseudo a été repris par quelqu'un d'autre
			if (!string.IsNullOrEmpty(userId) && !p.Name.StartsWith("login:")) continue;
			if (p.Value.Value<string>("login") == login || (p.Value.Value<string>("name") ?? "").ToLowerInvariant() == login) return p.Name;
		}
		return null;
	}

	// ---------- Points ----------

	bool Commande(JObject data, JObject cfg)
	{
		int niveau, requis;
		int.TryParse(Arg("level"), out niveau);
		int.TryParse(cfg.Value<string>("permission"), out requis);
		if (niveau < requis) return true;

		string[] mots = Arg("text").Trim().Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
		if (mots.Length <= 1)
		{
			JObject p = (JObject)data["points"];
			List<string> scores = new List<string>();
			for (int k = 0; k < MAISONS.Length; k++) scores.Add(NOMS[k] + " " + p.Value<int>(MAISONS[k]));
			Ecrire(string.Join(" | ", scores.ToArray()));
			return true;
		}

		bool montantLu = false;
		int montant = 0;
		string cible = "";
		string pseudo = "";
		for (int k = 1; k < mots.Length; k++)
		{
			int v;
			if (mots[k].StartsWith("@") && pseudo == "") pseudo = mots[k].Substring(1);
			else if (!montantLu && LireEntier(mots[k], out v)) { montant = v; montantLu = true; }
			else cible += " " + mots[k];
		}
		if (!montantLu || montant == 0) { Ecrire("Exemple : " + mots[0] + " serpentard 10, ou " + mots[0] + " @pseudo -5"); return true; }

		int maison;
		string nom = "";
		if (pseudo != "")
		{
			string cle = CleEleve(data, "", pseudo);
			if (cle == null) { Ecrire(pseudo + " n'a pas encore de maison."); return true; }
			maison = Array.IndexOf(MAISONS, data["students"][cle].Value<string>("house"));
			nom = data["students"][cle].Value<string>("name");
		}
		else maison = TrouverMaison(cible);
		if (maison < 0) { Ecrire("Maison inconnue. Les maisons : Gryffondor, Serpentard, Serdaigle ou Poufsouffle."); return true; }

		Points(data, cfg, maison, montant, Arg("by"), nom);
		return true;
	}

	void Points(JObject data, JObject cfg, int maison, int montant, string par, string eleve)
	{
		montant = Math.Max(-MAX_POINTS, Math.Min(MAX_POINTS, montant));
		JObject pts = (JObject)data["points"];
		int avant = pts.Value<int>(MAISONS[maison]);
		int apres = Math.Max(0, avant + montant); // jamais sous 0
		int delta = apres - avant;
		if (delta == 0) return;
		pts[MAISONS[maison]] = apres;

		JArray h = (JArray)data["history"];
		h.Insert(0, new JObject { ["house"] = MAISONS[maison], ["delta"] = delta, ["by"] = par, ["name"] = eleve, ["at"] = Maintenant() });
		while (h.Count > MAX_HISTORIQUE) h.RemoveAt(h.Count - 1);
		Sauver(data, "points");

		if (cfg.Value<bool>("announce"))
		{
			int n = Math.Abs(delta);
			string qui = eleve != "" ? (delta > 0 ? " grâce à " : " à cause de ") + eleve : "";
			Ecrire((delta > 0 ? "+" : "-") + n + (n > 1 ? " points" : " point") + " pour " + NOMS[maison] + qui + " (total : " + apres + ")");
		}
	}

	static bool LireEntier(string texte, out int valeur)
	{
		return int.TryParse((texte ?? "").Trim().Replace("\u2212", "-"), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out valeur);
	}

	// ---------- Reconnaissance des maisons (fautes de frappe acceptées) ----------

	// 0 à 3 : maison trouvée ; -1 : aucune ; -2 : plusieurs maisons citées
	static int TrouverMaison(string texte)
	{
		int trouvee = -1;
		List<string> mots = Mots(texte);
		// « pouf souffle », « gryffon dor » : on essaie aussi les mots collés deux à deux
		int nb = mots.Count;
		for (int i = 0; i + 1 < nb; i++) mots.Add(mots[i] + mots[i + 1]);
		foreach (string mot in mots)
		{
			int meilleure = -1, ecart = 99;
			for (int i = 0; i < MAISONS.Length; i++)
			{
				int d = Math.Min(Distance(mot, MAISONS[i]), Distance(mot, ANGLAIS[i]));
				// Début de mot assez long (« gryff », « serpent », « pouf ») ; « ser » seul est ambigu
				if (mot.Length >= 4 && MAISONS[i].StartsWith(mot)) d = 0;
				if (d < ecart) { ecart = d; meilleure = i; }
			}
			if (ecart > 3 || mot.Length < 4) continue;
			if (trouvee >= 0 && trouvee != meilleure) return -2;
			trouvee = meilleure;
		}
		return trouvee;
	}

	static bool ContientHasard(string texte)
	{
		foreach (string mot in Mots(texte))
			foreach (string h in HASARD) if (Distance(mot, h) <= 1) return true;
		return false;
	}

	// Mots en minuscules, sans accents ni ponctuation
	static List<string> Mots(string texte)
	{
		List<string> mots = new List<string>();
		StringBuilder mot = new StringBuilder();
		foreach (char c in (texte ?? "").Normalize(NormalizationForm.FormD) + " ")
		{
			if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
			if (char.IsLetter(c)) mot.Append(char.ToLowerInvariant(c));
			else if (mot.Length > 0) { mots.Add(mot.ToString()); mot.Length = 0; }
		}
		return mots;
	}

	static int Distance(string a, string b)
	{
		int[,] d = new int[a.Length + 1, b.Length + 1];
		for (int i = 0; i <= a.Length; i++) d[i, 0] = i;
		for (int j = 0; j <= b.Length; j++) d[0, j] = j;
		for (int i = 1; i <= a.Length; i++)
			for (int j = 1; j <= b.Length; j++)
				d[i, j] = Math.Min(Math.Min(d[i - 1, j] + 1, d[i, j - 1] + 1), d[i - 1, j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1));
		return d[a.Length, b.Length];
	}

	// ---------- Variable ----------

	JObject ConfigParDefaut()
	{
		return new JObject
		{
			["rewardName"] = "Choixpeau magique", ["refund"] = true, ["random"] = true, ["reply"] = true,
			["command"] = "!points", ["permission"] = "30", ["announce"] = true, ["colors"] = new JObject()
		};
	}

	JObject PointsAZero()
	{
		JObject p = new JObject();
		foreach (string m in MAISONS) p[m] = 0;
		return p;
	}

	JObject Charger()
	{
		JObject data = null;
		try
		{
			string json = CPH.GetGlobalVar<string>(VARIABLE, true);
			if (!string.IsNullOrEmpty(json)) data = JObject.Parse(json);
		}
		catch (Exception e) { CPH.LogWarn("[Maisons] Variable illisible, elle sera recréée : " + e.Message); }
		if (data == null) data = new JObject();
		if (!(data["config"] is JObject)) data["config"] = new JObject();
		foreach (JProperty p in ConfigParDefaut().Properties()) if (data["config"][p.Name] == null) data["config"][p.Name] = p.Value;
		if (!(data["points"] is JObject)) data["points"] = PointsAZero();
		foreach (string m in MAISONS) if (data["points"][m] == null) data["points"][m] = 0;
		if (!(data["students"] is JObject)) data["students"] = new JObject();
		if (!(data["history"] is JArray)) data["history"] = new JArray();
		return data;
	}

	void Sauver(JObject data, string evenement)
	{
		// Toujours croissant : les pages écartent les valeurs arrivées en retard
		long avant = data.Value<long?>("updated") ?? 0;
		data["updated"] = Math.Max(Maintenant(), avant + 1);
		CPH.SetGlobalVar(VARIABLE, data.ToString(Formatting.None), true);
		try
		{
			JObject msg = new JObject { ["source"] = "maisons", ["event"] = evenement, ["data"] = data };
			CPH.WebsocketBroadcastJson(msg.ToString(Formatting.None));
		}
		catch (Exception) { }
	}

	static long Maintenant() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds; }

	string Arg(string nom)
	{
		object v;
		return args.TryGetValue(nom, out v) && v != null ? v.ToString() : "";
	}
}
