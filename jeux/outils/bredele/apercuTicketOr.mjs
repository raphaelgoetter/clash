// ============================================================
// apercuTicketOr.mjs — Aperçu local de l'image du Ticket d'Or de Fortune
// Bredele (rien n'est posté) :
//   node --env-file=.env jeux/outils/bredele/apercuTicketOr.mjs [sortie.png] [nom]
// Règles : jeux/docs/bredele.md.
// ============================================================

import { writeFileSync } from "node:fs";
import { getTicketImage } from "../../services/bredeleImage.js";

const sortie = process.argv[2] ?? "temp/ticket-or.png";
const nom = process.argv[3] ?? "Schnoke du Ried";
if (
  !process.env.BLOB_READ_WRITE_TOKEN &&
  process.env.JEUX_BLOB_READ_WRITE_TOKEN
)
  process.env.BLOB_READ_WRITE_TOKEN = process.env.JEUX_BLOB_READ_WRITE_TOKEN;

const { buffer } = await getTicketImage({ nom, numero: 3, jour: "2027-01-12" });
writeFileSync(sortie, buffer);
console.log(`Image écrite : ${sortie}`);
