// Vercel's entry to the live feeds. vercel.json sends every /api/… here.
import { createHostedHandler } from '../server/hosted/handler.js';
import { askedUrl } from '../server/hosted/askedUrl.js';

const handle = createHostedHandler();

export default function live(req, res) {
  req.url = askedUrl(req.url);
  return handle(req, res);
}
