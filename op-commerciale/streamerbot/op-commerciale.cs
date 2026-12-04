// =====================================================================
//  Op commerciale | Gérer : action Streamer.bot (sous-action « Execute C# Code »)
//  Garde l'état des opérations commerciales dans une variable globale persistante
//  (JSON « opCommerciale »), lue par l'overlay et le dock :
//  segment en cours, carte promo affichée, intégrations faites, points cochés,
//  demandes de publication Discord. Envoie aussi les messages du chat.
//
//  Aucun déclencheur à ajouter : l'overlay et le dock appellent cette action.
//  Plusieurs pages peuvent envoyer le même événement : les doublons sont ignorés (msgId).
//
//  Arguments acceptés :
//    mode : config | start | stop | card | check | setDone | say | command | request | requestClaim | requestDone | reset
//    config : JSON publié par l'overlay (mode config)
//    opId   : identifiant de l'opération (modes start, check, setDone, request)
//    index, value : point coché ou décoché (mode check)
//    count  : nombre d'intégrations faites (mode setDone)
//    text   : message à envoyer dans le chat (modes say et command)
//    msgId  : identifiant de l'événement (anti-doublon)
//    kind   : annonce | regie (mode request)
//    n, by, ok, error : suivi d'une publication Discord (modes requestClaim et requestDone)
// =====================================================================
using System;
using System.Collections.Generic;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

public class CPHInline
{
	// ---------- À personnaliser ----------
	const string VARIABLE = "opCommerciale";   // même nom que dans l'overlay et le dock
	const long INTEGRATION_MIN_MS = 60000;      // un segment plus court ne compte pas comme une intégration
	// -------------------------------------

	static readonly object verrou = new object();
	static readonly Dictionary<string, bool> evenementsTraites = new Dictionary<string, bool>();
	static readonly List<string> ordreEvenements = new List<string>();
	static long derniereReponse = 0; // heure de la dernière réponse à la commande du chat

	public bool Execute()
	{
		string msgId = Arg("msgId").Trim();
		lock (verrou)
		{
			if (msgId != "")
			{
				if (evenementsTraites.ContainsKey(msgId)) return true; // doublon ignoré
				evenementsTraites[msgId] = true;
				ordreEvenements.Add(msgId);
				while (ordreEvenements.Count > 500) { evenementsTraites.Remove(ordreEvenements[0]); ordreEvenements.RemoveAt(0); }
			}
			try { return Executer(); }
			catch (Exception e)
			{
				CPH.LogError("[Op commerciale] " + e.Message + "\n" + e.StackTrace);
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
				JObject nouveau = null;
				try { nouveau = JObject.Parse(Arg("config")); } catch (Exception) { }
				if (nouveau == null) return false;
				data["config"] = nouveau;
				Sauver(data, "config");
				return true;
			}
			case "start":
			{
				string opId = Arg("opId").Trim();
				if (opId == "") return false;
				JObject seg = data["segment"] as JObject;
				// Une autre opération était à l'écran : son segment est terminé
				if (seg != null && seg.Value<string>("opId") != opId) Terminer(data);
				else if (seg != null) return true; // déjà lancé
				long maintenant = Maintenant();
				JObject done = (JObject)data["done"];
				int faites = done.Value<int?>(opId) ?? 0;
				data["segment"] = new JObject
				{
					["opId"] = opId,
					["startedAt"] = maintenant,
					["integration"] = faites + 1,
					["cardUntil"] = maintenant + (long)(Duree(cfg) * 1000)
				};
				((JObject)data["checks"])[opId] = new JArray(); // points à cocher remis à zéro
				Sauver(data, "start");
				string texte = Arg("text").Trim();
				if (texte != "") Envoyer(cfg, texte);
				return true;
			}
			case "stop":
			{
				Terminer(data);
				Sauver(data, "stop");
				return true;
			}
			case "card":
			{
				// Carte promo affichée tout de suite (bouton œil du dock, commande du chat)
				JObject seg = data["segment"] as JObject;
				if (seg == null) return true;
				seg["cardUntil"] = Maintenant() + (long)(Duree(cfg) * 1000);
				Sauver(data, "card");
				return true;
			}
			case "check":
			{
				string opId = Arg("opId").Trim();
				int index;
				if (opId == "" || !int.TryParse(Arg("index"), out index)) return false;
				JObject checks = (JObject)data["checks"];
				JArray liste = checks[opId] as JArray ?? new JArray();
				bool coche = Arg("value") == "true";
				bool present = false;
				for (int i = liste.Count - 1; i >= 0; i--)
					if ((int)liste[i] == index) { if (coche) present = true; else liste.RemoveAt(i); }
				if (coche && !present) liste.Add(index);
				checks[opId] = liste;
				Sauver(data, "check");
				return true;
			}
			case "setdone":
			{
				string opId = Arg("opId").Trim();
				int n;
				if (opId == "" || !int.TryParse(Arg("count"), out n)) return false;
				((JObject)data["done"])[opId] = Math.Max(0, n);
				Sauver(data, "setDone");
				return true;
			}
			case "say":
			{
				string texte = Arg("text").Trim();
				if (texte == "") return false;
				Envoyer(cfg, texte);
				return true;
			}
			case "command":
			{
				// Commande du chat (ex. !code) : réponse, puis carte promo si elle s'affiche sur commande
				long maintenant = Maintenant();
				double delai = cfg.Value<double?>("chatCooldown") ?? 30;
				if (delai > 0 && maintenant - derniereReponse < (long)(delai * 1000)) return true;
				derniereReponse = maintenant;
				string texte = Arg("text").Trim();
				if (texte != "") Envoyer(cfg, texte);
				JObject seg = data["segment"] as JObject;
				if (seg != null && cfg.Value<string>("trigger") == "command")
				{
					seg["cardUntil"] = maintenant + (long)(Duree(cfg) * 1000);
					Sauver(data, "card");
				}
				return true;
			}
			case "request":
			{
				// Publication Discord demandée par le dock : l'overlay d'OBS (qui a les webhooks) la traite
				string kind = Arg("kind") == "regie" ? "regie" : "annonce";
				JObject req = data["request"] as JObject ?? new JObject();
				int n = (req.Value<int?>("n") ?? 0) + 1;
				data["request"] = new JObject
				{
					["n"] = n, ["kind"] = kind, ["opId"] = Arg("opId"), ["status"] = "pending", ["at"] = Maintenant()
				};
				Sauver(data, "request");
				return true;
			}
			case "requestclaim":
			{
				JObject req = data["request"] as JObject;
				if (req == null || req.Value<string>("n") != Arg("n") || req.Value<string>("status") != "pending") return true;
				req["status"] = "claimed";
				req["claimedBy"] = Arg("by");
				Sauver(data, "requestClaim");
				return true;
			}
			case "requestdone":
			{
				JObject req = data["request"] as JObject;
				if (req == null || req.Value<string>("n") != Arg("n")) return true;
				req["status"] = Arg("ok") == "true" ? "done" : "error";
				req["error"] = Arg("error");
				Sauver(data, "requestDone");
				return true;
			}
			case "reset":
			{
				JObject neuf = Vide();
				neuf["config"] = cfg;
				Sauver(neuf, "reset");
				return true;
			}
		}
		return false;
	}

	// Fin du segment : compte une intégration s'il a duré assez longtemps
	void Terminer(JObject data)
	{
		JObject seg = data["segment"] as JObject;
		if (seg == null) return;
		string opId = seg.Value<string>("opId");
		long debut = seg.Value<long?>("startedAt") ?? 0;
		if (opId != null && Maintenant() - debut >= INTEGRATION_MIN_MS)
		{
			JObject done = (JObject)data["done"];
			done[opId] = (done.Value<int?>(opId) ?? 0) + 1;
		}
		data["segment"] = null;
	}

	double Duree(JObject cfg)
	{
		double d = cfg.Value<double?>("duration") ?? 30;
		return Math.Max(5, Math.Min(600, d));
	}

	// Message dans le chat : Twitch et/ou YouTube selon les réglages de l'overlay
	void Envoyer(JObject cfg, string texte)
	{
		if (texte.Length > 480) texte = texte.Substring(0, 480);
		bool twitch = cfg["chatTwitch"] == null || cfg.Value<bool>("chatTwitch");
		bool youtube = cfg.Value<bool?>("chatYoutube") ?? false;
		if (twitch)
		{
			try { CPH.SendMessage(texte, true); } catch (Exception e) { CPH.LogWarn("[Op commerciale] Twitch : " + e.Message); }
		}
		if (youtube)
		{
			try { CPH.SendYouTubeMessageToLatestMonitored(texte, true); } catch (Exception e) { CPH.LogWarn("[Op commerciale] YouTube : " + e.Message); }
		}
	}

	JObject Vide()
	{
		return new JObject
		{
			["version"] = 1,
			["updated"] = 0,
			["config"] = new JObject { ["ops"] = new JArray() },
			["segment"] = null,
			["done"] = new JObject(),
			["checks"] = new JObject(),
			["request"] = new JObject { ["n"] = 0 }
		};
	}

	JObject Charger()
	{
		JObject data = null;
		try
		{
			string brut = CPH.GetGlobalVar<string>(VARIABLE, true);
			if (!string.IsNullOrEmpty(brut)) data = JObject.Parse(brut);
		}
		catch (Exception) { }
		if (data == null) data = Vide();
		JObject vide = Vide();
		foreach (JProperty p in vide.Properties())
			if (data[p.Name] == null || (p.Name != "segment" && data[p.Name].Type == JTokenType.Null)) data[p.Name] = p.Value;
		if (!(data["config"] is JObject)) data["config"] = vide["config"];
		return data;
	}

	void Sauver(JObject data, string evenement)
	{
		data["updated"] = Maintenant();
		CPH.SetGlobalVar(VARIABLE, data.ToString(Formatting.None), true);
		// Prévient l'overlay et le dock
		try
		{
			JObject msg = new JObject { ["source"] = "op-commerciale", ["event"] = evenement, ["variable"] = VARIABLE, ["data"] = data };
			CPH.WebsocketBroadcastJson(msg.ToString(Formatting.None));
		}
		catch (Exception) { }
	}

	static long Maintenant() => (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;

	string Arg(string nom)
	{
		object v;
		return args.TryGetValue(nom, out v) && v != null ? v.ToString() : "";
	}
}
