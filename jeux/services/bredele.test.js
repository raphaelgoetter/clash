import { test } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "@upstash/redis";
import {
  MESSAGES,
  AMBIANCES,
  CHOIX,
  JOKER,
  slugRole,
  profilDepuisRoles,
  messagesPersonnels,
  choisirMessage,
  ouvrirBredele,
  lireBredeleDuJour,
} from "./bredele.js";
import {
  messageBoite,
  messagePrediction,
} from "../discord/handlers/bredele.js";
import { SALON_BREDELE_ID } from "../serveur.js";

// Générateur pseudo-aléatoire reproductible
function rngDe(graine) {
  let x = graine;
  return () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
}

const tousLesMessages = () => [
  ...Object.values(MESSAGES.generaux).flat(),
  ...Object.values(MESSAGES.signes).flat(),
  ...Object.values(MESSAGES.zones).flat(),
  ...Object.values(MESSAGES.departements).flat(),
];

test("données : 90 messages par ambiance, identifiants uniques, textes courts", () => {
  assert.deepEqual(AMBIANCES, [
    "chance",
    "amour",
    "avenir",
    "absurde",
    "boulot",
    "idees",
  ]);
  for (const a of AMBIANCES) assert.equal(MESSAGES.generaux[a].length, 90, a);
  assert.equal(Object.keys(MESSAGES.signes).length, 12);
  assert.equal(Object.keys(MESSAGES.zones).length, 12);
  assert.equal(Object.keys(MESSAGES.departements).length, 11);
  const tous = tousLesMessages();
  assert.equal(
    new Set(tous.map((m) => m.id)).size,
    tous.length,
    "identifiants uniques",
  );
  for (const m of tous) {
    assert.ok(m.texte.length > 10 && m.texte.length < 300, m.id);
    assert.ok(!m.texte.includes("[M]"), m.id);
    assert.ok(
      !/\bune schnoke\b/i.test(m.texte),
      `${m.id} : schnoke est masculin`,
    );
  }
});

test("profil : rôles d'Alsace Commu reconnus malgré émojis, accents et majuscules", () => {
  assert.equal(slugRole("📍zone Strasbourg"), "zone-strasbourg");
  assert.equal(slugRole("🌍 Meurthe-Et-Moselle"), "meurthe-et-moselle");
  assert.equal(slugRole("👽 Venu d'ailleurs"), "venu-d-ailleurs");
  assert.deepEqual(
    profilDepuisRoles([
      "🍻 Majeur(e)",
      "♌lion",
      "📍zone Sélestat",
      "🥨 Bas-Rhin",
      "👥 Membre",
    ]),
    {
      majeur: true,
      signe: "lion",
      zone: "selestat",
      departement: "bas-rhin",
    },
  );
  assert.deepEqual(
    profilDepuisRoles(["🧒 Mineur(e)", "♓poisson", "👽 Venu d'ailleurs"]),
    {
      majeur: false,
      signe: "poisson",
      zone: null,
      departement: "venu-d-ailleurs",
    },
  );
  assert.deepEqual(profilDepuisRoles([]), {
    majeur: false,
    signe: null,
    zone: null,
    departement: null,
  });
});

test("âge : jamais de message réservé aux majeurs sans le rôle Majeur(e)", () => {
  const mineur = {
    majeur: false,
    signe: "lion",
    zone: "colmar",
    departement: "haut-rhin",
  };
  assert.ok(messagesPersonnels(mineur).every((m) => !m.majeur));
  assert.ok(
    messagesPersonnels({ ...mineur, majeur: true }).some((m) => m.majeur),
    "crémant du Haut-Rhin",
  );
  const rng = rngDe(3);
  for (let i = 0; i < 2000; i++)
    assert.ok(!choisirMessage(mineur, i % 3, { rng }).message.majeur);
});

test("tirage : 1er bredele chance, 2e amour (personnel une fois sur trois), 3e autre ambiance", () => {
  const profil = {
    majeur: true,
    signe: "lion",
    zone: "strasbourg",
    departement: "bas-rhin",
  };
  const rng = rngDe(7);
  const general = /^(chance|amour|avenir|absurde|boulot|idees)-/;
  for (const [choix, ambiance] of [
    [0, "chance"],
    [1, "amour"],
  ]) {
    let perso = 0;
    for (let i = 0; i < 3000; i++) {
      const { id } = choisirMessage(profil, choix, { rng }).message;
      if (!general.test(id)) perso++;
      else assert.ok(id.startsWith(`${ambiance}-`), id);
    }
    assert.ok(
      perso > 850 && perso < 1150,
      `${perso} messages personnels sur 3000 (bredele ${choix + 1})`,
    );
  }
  // 3e bredele : jamais personnel, jamais chance ni amour, les 3 autres ambiances
  const vues = new Set();
  for (let i = 0; i < 600; i++) {
    const { id } = choisirMessage(profil, 2, { rng }).message;
    assert.match(id, /^(avenir|absurde|boulot|idees)-/);
    vues.add(id.split("-")[0]);
  }
  assert.deepEqual([...vues].sort(), CHOIX[2].ambiances.slice().sort());
  // Sans rôle reconnu : toujours général
  for (let i = 0; i < 200; i++)
    assert.match(
      choisirMessage({ majeur: false }, i % 3, { rng }).message.id,
      /^(chance|amour|avenir|absurde|boulot|idees)-/,
    );
});

test("anti-répétition : ni déjà vu, ni sorti aujourd'hui ; lot épuisé = il recommence", () => {
  const profil = { majeur: false, signe: null, zone: null, departement: null };
  const rng = rngDe(11);
  const generaux = Object.values(MESSAGES.generaux).flat();
  // Dans chaque ambiance : la moitié déjà vue, un quart sorti aujourd'hui
  const vus = new Set(generaux.filter((_, i) => i % 2 === 0).map((m) => m.id));
  const sortis = new Set(
    generaux.filter((_, i) => i % 4 === 1).map((m) => m.id),
  );
  for (let i = 0; i < 500; i++) {
    const { message, oublier } = choisirMessage(profil, i % 3, {
      vus,
      sortis,
      rng,
    });
    assert.ok(!vus.has(message.id) && !sortis.has(message.id), message.id);
    assert.deepEqual(oublier, []);
  }
  // Tout vu : le lot tiré recommence (oublier = tout le lot), sans les sortis du jour
  const toutVu = new Set(generaux.map((m) => m.id));
  const { message, oublier } = choisirMessage(profil, 2, {
    vus: toutVu,
    sortis,
    rng,
  });
  assert.ok(oublier.length >= 85 && oublier.includes(message.id));
  assert.ok(!sortis.has(message.id));
});

test("repli joker : ambiance du bredele épuisée → joker ; personnels épuisés → ambiance ; tout vu → l'ambiance recommence", () => {
  const ids = (a) => MESSAGES.generaux[a].map((m) => m.id);
  const sansRole = { majeur: true, signe: null, zone: null, departement: null };
  const rng = rngDe(21);
  // Toute la chance vue : le 1er bredele pioche dans le joker, sans rien oublier
  const chanceVue = new Set(ids("chance"));
  for (let i = 0; i < 300; i++) {
    const { message, oublier } = choisirMessage(sansRole, 0, {
      vus: chanceVue,
      rng,
    });
    assert.ok(JOKER.includes(message.id.split("-")[0]), message.id);
    assert.deepEqual(oublier, []);
  }
  // Joker : seules les ambiances où le joueur a du neuf
  const jokerPresqueVu = new Set([
    ...ids("avenir"),
    ...ids("absurde"),
    ...ids("idees"),
  ]);
  for (let i = 0; i < 200; i++)
    assert.match(
      choisirMessage(sansRole, 2, { vus: jokerPresqueVu, rng }).message.id,
      /^boulot-/,
    );
  // Personnels tous vus : l'ambiance du bredele (amour), jamais un personnel
  const profil = {
    majeur: true,
    signe: "lion",
    zone: "colmar",
    departement: "haut-rhin",
  };
  const persoVus = new Set(messagesPersonnels(profil).map((m) => m.id));
  for (let i = 0; i < 300; i++)
    assert.match(
      choisirMessage(profil, 1, { vus: persoVus, rng }).message.id,
      /^amour-/,
    );
  // Chance et joker tout vus : la chance recommence
  const toutVu = new Set([...ids("chance"), ...JOKER.flatMap(ids)]);
  const { message, oublier } = choisirMessage(sansRole, 0, {
    vus: toutVu,
    rng,
  });
  assert.match(message.id, /^chance-/);
  assert.deepEqual(oublier.sort(), ids("chance").sort());
});

test("boîte : 3 bredele anonymes, boutons réservés au lanceur, aucune notification", () => {
  const boite = messageBoite("123");
  assert.deepEqual(boite.allowed_mentions, { parse: [] });
  const boutons = boite.components[0].components;
  assert.equal(boutons.length, 3);
  assert.ok(
    boutons.every(
      (b, k) =>
        b.custom_id === `bredele_choix:123:${k}` &&
        b.emoji.name === "🍪" &&
        !b.label,
    ),
  );
  const prediction = messagePrediction("123", { texte: "Hopla !", choix: 1 });
  assert.equal(prediction.content, "## 🍪 Le bredele de <@123>\n> Hopla !");
  assert.deepEqual(prediction.components, []);
});

if (Redis.isFake) {
  test("ouverture : une fois par jour, puis le même bredele ; illimité dans le salon de test (faux Redis)", async () => {
    const now = Date.UTC(2027, 0, 10, 12);
    const profil = {
      majeur: false,
      signe: "lion",
      zone: null,
      departement: null,
    };
    const premier = await ouvrirBredele("joueur-test", profil, 2, { now });
    assert.ok(premier.bredele && !premier.deja);
    assert.equal(premier.bredele.choix, 2);
    assert.deepEqual(
      await lireBredeleDuJour("joueur-test", { now }),
      premier.bredele,
    );
    const second = await ouvrirBredele("joueur-test", profil, 0, { now });
    assert.equal(second.deja, true);
    assert.deepEqual(second.bredele, premier.bredele);
    // Lendemain : nouveau bredele, jamais le même message
    const lendemain = await ouvrirBredele("joueur-test", profil, 0, {
      now: now + 24 * 3600 * 1000,
    });
    assert.ok(!lendemain.deja && lendemain.bredele.id !== premier.bredele.id);
    // Un autre joueur le même jour : pas le message du premier
    const autre = await ouvrirBredele("joueur-test-2", profil, 1, { now });
    assert.notEqual(autre.bredele.id, premier.bredele.id);
    // Salon de test : rien d'écrit
    await ouvrirBredele("joueur-test-3", profil, 0, { now, test: true });
    assert.equal(await lireBredeleDuJour("joueur-test-3", { now }), null);
  });
}

if (Redis.isFake) {
  test("route et handler : boîte publique, refus privés, prédiction, une fois par jour (faux Redis, Discord simulé)", async () => {
    const { routeBredele } = await import("../discord/routes/bredele.js");
    const vraiFetch = globalThis.fetch;
    const appAvant = process.env.DISCORD_APP_ID;
    process.env.DISCORD_APP_ID = "app";
    const appels = [];
    globalThis.fetch = async (url, opts = {}) => {
      appels.push({
        url: String(url),
        method: opts.method ?? "GET",
        body: opts.body ? JSON.parse(opts.body) : null,
      });
      return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
    };
    const reponse = () => {
      const res = {
        envoye: null,
        status: () => res,
        json: (d) => ((res.envoye = d), res),
      };
      return res;
    };
    const attendre = () => new Promise((r) => setTimeout(r, 50));
    const membre = { user: { id: "joueur-route" }, roles: [] };
    try {
      // /bredele : réponse différée publique, puis la boîte
      let res = reponse();
      await routeBredele(
        {
          type: 2,
          token: "t0",
          channel_id: "ailleurs",
          member: membre,
          data: { name: "bredele" },
        },
        res,
      );
      if (SALON_BREDELE_ID) {
        // Hors du salon permis : refus privé immédiat qui nomme le salon
        assert.equal(res.envoye.type, 4);
        assert.equal(res.envoye.data.flags, 64);
        assert.match(
          res.envoye.data.content,
          new RegExp(`<#${SALON_BREDELE_ID}>`),
        );
      }

      res = reponse();
      await routeBredele(
        {
          type: 2,
          token: "t1",
          channel_id: SALON_BREDELE_ID ?? "c",
          member: membre,
          data: { name: "bredele" },
        },
        res,
      );
      assert.deepEqual(res.envoye, { type: 5 });
      await attendre();
      const boite = appels.at(-1);
      assert.equal(boite.method, "PATCH");
      const bouton = boite.body.components[0].components[0];
      assert.match(bouton.custom_id, /^bredele_choix:joueur-route:\d$/);

      // Bouton cliqué par un autre : refus privé immédiat
      res = reponse();
      await routeBredele(
        {
          type: 3,
          token: "t2",
          member: { user: { id: "intrus" } },
          data: { custom_id: bouton.custom_id },
        },
        res,
      );
      assert.equal(res.envoye.type, 4);
      assert.equal(res.envoye.data.flags, 64);
      assert.match(
        res.envoye.data.content,
        /Cette boîte est à <@joueur-route>/,
      );

      // Le lanceur choisit : la prédiction remplace la boîte
      res = reponse();
      await routeBredele(
        {
          type: 3,
          token: "t2",
          member: membre,
          data: { custom_id: bouton.custom_id },
        },
        res,
      );
      assert.deepEqual(res.envoye, { type: 6 });
      await attendre();
      const prediction = appels.at(-1);
      assert.equal(prediction.method, "PATCH");
      assert.match(prediction.body.content, /^## .+ de <@joueur-route>\n> /);
      assert.deepEqual(prediction.body.components, []);

      // Deuxième /bredele le même jour : réponse publique supprimée, refus privé
      res = reponse();
      await routeBredele(
        {
          type: 2,
          token: "t3",
          channel_id: SALON_BREDELE_ID ?? "c",
          member: membre,
          data: { name: "bredele" },
        },
        res,
      );
      await attendre();
      const [suppression, refus] = appels.slice(-2);
      assert.equal(suppression.method, "DELETE");
      assert.equal(refus.method, "POST");
      assert.equal(refus.body.flags, 64);
      assert.match(refus.body.content, /déjà ouvert ton bredele/);
    } finally {
      globalThis.fetch = vraiFetch;
      if (appAvant === undefined) delete process.env.DISCORD_APP_ID;
      else process.env.DISCORD_APP_ID = appAvant;
    }
  });
}
