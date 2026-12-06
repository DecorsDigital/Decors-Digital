import Shell from "../editorial-shell";import {contactData} from "../../data";
const pastEditions = [
  {
    title: "The Future of Digital Marketing in 2024",
    date: "January 15, 2024",
    description: "Exploring emerging trends, AI integration, and what businesses need to know to stay ahead.",
    topics: ["AI Marketing", "Automation", "Personalization", "Data Privacy"]
  },
  {
    title: "Social Media Strategy Masterclass",
    date: "December 20, 2023",
    description: "Deep dive into platform-specific strategies and content creation best practices.",
    topics: ["Content Strategy", "Platform Optimization", "Engagement", "Analytics"]
  },
  {
    title: "E-commerce Growth Hacks",
    date: "November 28, 2023",
    description: "Proven strategies to boost online sales and improve customer retention.",
    topics: ["Conversion Optimization", "Customer Journey", "Retention", "UX Design"]
  },
  {
    title: "Brand Building in the Digital Age",
    date: "October 30, 2023",
    description: "How to create a strong brand presence across digital channels.",
    topics: ["Brand Identity", "Digital Presence", "Storytelling", "Community Building"]
  },
  {
    title: "SEO Trends and Algorithm Updates",
    date: "September 25, 2023",
    description: "Latest search engine updates and how to adapt your SEO strategy.",
    topics: ["Algorithm Updates", "Technical SEO", "Content Optimization", "Local SEO"]
  },
  {
    title: "Paid Advertising ROI Optimization",
    date: "August 18, 2023",
    description: "Maximizing returns on your advertising spend across all platforms.",
    topics: ["ROI Optimization", "Campaign Management", "Audience Targeting", "Budget Allocation"]
  }
]


export default function Page(){return <Shell label="Newsletter" title="A fresh perspective." description="Ideas and insights on digital marketing, creativity and growth."><section className="dd-section"><div className="dd-wrap"><h2>Stay in touch.</h2><p>Contact us to express interest in receiving our newsletter.</p><a className="dd-button" href={"mailto:"+contactData.email+"?subject=Newsletter%20interest"}>Email us ↗</a><div className="dd-grid">{pastEditions.map(p=><article className="dd-service" key={p.title}><span className="dd-kicker">{p.date}</span><h3>{p.title}</h3><p>{p.description}</p></article>)}</div></div></section></Shell>}