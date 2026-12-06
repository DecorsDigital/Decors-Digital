import Shell from "../editorial-shell";
const openPositions = [
  {
    title: "Video Editor",
    link: "https://forms.gle/tPqJL3wdssJdyvUX9",
  },
  {
    title: "3D Motion Designer",
    link: "https://forms.gle/9zxoVpWMGunB1cp89",
  },
  {
    title: "Designer",
    link: "https://forms.gle/Navu9DpfkZpKxZwP7",
  },
  {
    title: "Copywriter",
    link: "https://forms.gle/22A3qfv9DnRjKRZE7",
  },
];


export default function Page(){return <Shell label="Careers" title="Make good things with us." description="Explore opportunities to join our creative team."><section className="dd-section"><div className="dd-wrap"><h2>Open positions.</h2><div className="dd-grid">{openPositions.map(p=><article className="dd-service" key={p.title}><h3>{p.title}</h3><a className="dd-textlink" href={p.link} target="_blank" rel="noopener noreferrer">Apply now ↗</a></article>)}</div></div></section></Shell>}