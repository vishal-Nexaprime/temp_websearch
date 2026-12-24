import nodemailer from "nodemailer";
import type { PublicResult } from "../types/search";

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function sendResultsMail(to: string, topic: string, results: PublicResult[]) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) throw new Error("Email is not configured in .env.local");

  const port = Number(SMTP_PORT ?? 465);
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });

  const top = results.slice(0, 10);
  await transporter.sendMail({
    from: `Discoverly <${SMTP_USER}>`,
    to,
    subject: `Your search results: ${topic}`,
    text: top.map((r) => `${r.rank}. ${r.url}\n${r.description}`).join("\n\n"),
    html: `<h2>Top results for ${esc(topic)}</h2><ol>${top
      .map((r) => `<li><a href="${esc(r.url)}">${esc(r.url)}</a><p>${esc(r.description)}</p></li>`)
      .join("")}</ol>`,
  });
}