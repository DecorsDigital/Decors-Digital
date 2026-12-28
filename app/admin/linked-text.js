import { linkParts } from "../operations/links.mjs";
import staff from "./staff.module.css";

export default function LinkedText({ text }) {
  return linkParts(text).map((part, i) => part.href ?
    <a key={i} className={staff.link} href={part.href} target="_blank" rel="noopener noreferrer nofollow">{part.text}</a> : part.text);
}
