import {Career} from "../reference-inner";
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



export default function Page(){return <Career positions={openPositions}/>;}