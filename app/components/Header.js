"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useState,useEffect} from "react";
import {CALENDLY_URL} from "../constants";
const links=[["Services","/services"],["Work","/projects"],["About","/about-us"],["Clients","/clients"],["Insights","/blog"],["Career","/career"]];
export default function Header(){
 const pathname=usePathname();const [open,setOpen]=useState(false);
 useEffect(()=>{setOpen(false)},[pathname]);
 return <header className="dd-nav"><div className="dd-nav-inner"><Link className="dd-brand" href="/" aria-label="Decor's Digital home">Decor's Digital.</Link><button type="button" className="dd-menu-toggle" aria-expanded={open} aria-controls="dd-main-nav" onClick={()=>setOpen(!open)}>{open?"Close":"Menu"}</button><nav id="dd-main-nav" className="dd-nav-links" data-open={open} aria-label="Main navigation">{links.map(([label,href])=><Link key={href} href={href} aria-current={pathname===href?"page":undefined} onClick={()=>setOpen(false)}>{label}</Link>)}<Link className="dd-nav-cta" href="/contact" onClick={()=>setOpen(false)}>Let's talk ↗</Link><a href={CALENDLY_URL} target="_blank" rel="noopener noreferrer">Book a call</a></nav></div></header>;
}