# Decor's Digital - Next.js Website

[![Next.js](https://img.shields.io/badge/Next.js-15.4.6-black.svg)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.1.0-blue.svg)](https://reactjs.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.0-blue.svg)](https://tailwindcss.com/)
[![Bootstrap](https://img.shields.io/badge/Bootstrap-5.3.7-purple.svg)](https://getbootstrap.com/)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

A modern, responsive business website built with Next.js 15, featuring clean design, smooth animations, and comprehensive page layouts for professional businesses and agencies. This project combines the power of Next.js with Bootstrap and Tailwind CSS for optimal performance and design flexibility.

## 🚀 Live Demo

- **[Live Preview](https://decorsdigital.com)** (when deployed)
- **[GitHub Repository](https://github.com/mubinakib5/Decors-Digital)**

## ✨ Features

### 🎨 Design & UI/UX

- **Modern & Clean Design**: Professional business aesthetic with contemporary styling
- **Fully Responsive**: Optimized for all devices (desktop, tablet, mobile)
- **Smooth Animations**: AOS (Animate On Scroll) integration for engaging user experience
- **Accessibility**: WCAG compliant with proper semantic HTML structure
- **SEO Optimized**: Meta tags, structured data, and performance optimized

### 📱 Pages & Components

- **Homepage**: Hero section with video background, services showcase, testimonials, portfolio
- **About Us**: Company information, team members, mission & vision
- **Services**: Detailed service offerings with interactive tabs
- **Portfolio/Projects**: Project showcase with carousel functionality
- **Blog**: Article listings and detailed blog posts with dynamic routing
- **Contact**: Contact forms and location information with Calendly integration
- **Authentication**: Sign-in and sign-up pages
- **Legal Pages**: Privacy policy, terms & conditions
- **404 Error Page**: Custom error handling

### 🛠 Technical Features

- **Next.js 15.4.6**: Latest React framework with App Router
- **React 19.1.0**: Latest React features and performance improvements
- **Tailwind CSS v4**: Modern utility-first CSS framework
- **Bootstrap 5.3.7**: Additional UI components and utilities
- **Static Export**: Optimized for static hosting and CDN deployment
- **Owl Carousel**: Touch-enabled carousel for testimonials and portfolios
- **Iconify**: Modern icon system with extensive icon library
- **Calendly Integration**: Seamless appointment booking system

## 📦 Installation

### Prerequisites

- **Node.js**: 18.0+ (recommended: 20.0+)
- **npm** or **yarn** package manager
- **Git** for version control

### Quick Start

1. **Clone the repository**

   ```bash
   git clone https://github.com/mubinakib5/Decors-Digital.git
   cd Decors-Digital
   ```

2. **Install dependencies**

   ```bash
   npm install
   # or
   yarn install
   ```

3. **Start development server**

   ```bash
   npm run dev
   # or
   yarn dev
   ```

4. **Open your browser**
   - Navigate to `http://localhost:3000`
   - The website should now be running locally

## 📁 Project Structure

```
Decors-Digital/
├── app/                      # Next.js App Router directory
│   ├── components/           # React components
│   │   ├── ui/              # Reusable UI components
│   │   └── ...              # Page-specific components
│   ├── about-us/            # About page
│   ├── blog/                # Blog pages with dynamic routing
│   ├── contact/             # Contact page
│   ├── projects/            # Projects page
│   ├── services/            # Services page
│   ├── globals.css          # Global styles
│   ├── layout.js            # Root layout component
│   └── page.js              # Homepage
├── public/                  # Static assets
│   ├── assets/              # Images, icons, and media
│   │   ├── images/          # Image assets
│   │   ├── js/              # JavaScript files
│   │   └── libs/            # Third-party libraries
│   ├── favicon.ico          # Website favicon
│   ├── robots.txt           # SEO robots file
│   ├── sitemap.xml          # SEO sitemap
│   └── site.webmanifest     # PWA manifest
├── .cpanel.yml              # cPanel deployment configuration
├── next.config.mjs          # Next.js configuration
├── package.json             # Project dependencies
├── tailwind.config.js       # Tailwind CSS configuration
├── postcss.config.mjs       # PostCSS configuration
└── README.md               # This file
```

## 🎯 Key Pages

| Page         | Description                    | Features                                               |
| ------------ | ------------------------------ | ------------------------------------------------------ |
| **Homepage** | Landing page with hero section | Video background, services, testimonials, portfolio preview |
| **About Us** | Company information            | Team showcase, company history, mission statement      |
| **Services** | Service offerings              | Interactive tabs, service cards, feature comparison    |
| **Projects** | Portfolio showcase             | Project carousel, filtering, detailed project pages    |
| **Blog**     | Content marketing              | Article listings, dynamic routing, search functionality |
| **Contact**  | Contact information            | Contact forms, Calendly integration, business hours    |

## 🚀 Deployment

### Vercel Deployment (Recommended)

1. **Connect to Vercel**
   - Push your code to GitHub
   - Connect your repository to Vercel
   - Deploy automatically on every push

2. **Manual Deployment**
   ```bash
   npm run build
   # Deploy the 'out' directory to your hosting provider
   ```

### cPanel Deployment

1. **Configure Git Repository**
   - Set up Git Version Control in cPanel
   - Update `.cpanel.yml` with your username
   - Push changes to trigger automatic deployment

2. **Manual Deployment**
   ```bash
   npm run build
   # Upload the 'out' directory to public_html/
   ```

### Static Hosting

The project is configured for static export, making it compatible with:
- **Netlify**
- **GitHub Pages**
- **AWS S3**
- **Any static hosting service**

## 🎨 Customization

### Colors & Branding

- Primary colors are defined in `tailwind.config.js`
- Logo files are located in `public/assets/images/logos/`
- Customize brand colors and typography in the Tailwind configuration

### Content Management

- Update content in React components under `app/components/`
- Replace images in `public/assets/images/` directory
- Modify text content in respective page components

### Styling

- Main stylesheet: `app/globals.css`
- Tailwind configuration: `tailwind.config.js`
- Component-specific styles: Inline or CSS modules

## 🚀 Performance Optimization

- **Static Export**: Pre-rendered pages for optimal performance
- **Image Optimization**: Next.js Image component with lazy loading
- **Code Splitting**: Automatic code splitting by Next.js
- **SEO Optimized**: Meta tags, structured data, and sitemap
- **CDN Ready**: Optimized for content delivery networks

## 🌐 Browser Support

- **Chrome** (latest)
- **Firefox** (latest)
- **Safari** (latest)
- **Edge** (latest)
- **Mobile browsers** (iOS Safari, Chrome Mobile)

## 📱 Responsive Breakpoints

- **Mobile**: < 576px
- **Tablet**: 576px - 991px
- **Desktop**: 992px+

## 🔧 Dependencies

### Core Dependencies

- **Next.js**: 15.4.6 - React framework
- **React**: 19.1.0 - UI library
- **React DOM**: 19.1.0 - React DOM rendering
- **Tailwind CSS**: 4.0 - Utility-first CSS framework
- **Bootstrap**: 5.3.7 - CSS framework
- **AOS**: 2.3.4 - Animate On Scroll library
- **jQuery**: 3.7.1 - JavaScript library
- **Owl Carousel**: 2.3.4 - Touch-enabled carousel
- **Iconify**: 1.0.8 - Icon system

### Development Dependencies

- **@tailwindcss/postcss**: 4.0 - PostCSS plugin
- **autoprefixer**: 10.4.21 - CSS vendor prefixing

## 🛠 Available Scripts

```bash
# Development
npm run dev          # Start development server
npm run build        # Build for production
npm run start        # Start production server
npm run lint         # Run ESLint

# Static Export
npm run export       # Export static files
```

## 🤝 Contributing

We welcome contributions! Please feel free to submit a Pull Request.

### Development Guidelines

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Code Style

- Follow Next.js best practices
- Use TypeScript for type safety (optional)
- Follow ESLint configuration
- Write meaningful commit messages

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

- **Design & Code**: Copyright © [Decor's Digital](https://www.decorsdigital.com/)
- **Original Template**: [ThemeWagon](https://themewagon.com)

## 👥 Authors

- **Decor's Digital Team** - _Design and Development_ - [Decor's Digital](https://www.decorsdigital.com/)
- **Mubin Akib** - _Next.js Implementation_ - [GitHub](https://github.com/mubinakib5)

## 🙏 Acknowledgments

- [Next.js](https://nextjs.org/) - React Framework
- [Tailwind CSS](https://tailwindcss.com/) - CSS Framework
- [Bootstrap](https://getbootstrap.com/) - CSS Framework
- [AOS](https://michalsnik.github.io/aos/) - Animate On Scroll
- [Owl Carousel](https://owlcarousel2.github.io/OwlCarousel2/) - Carousel Component
- [Iconify](https://iconify.design/) - Icon System
- [Calendly](https://calendly.com/) - Appointment Scheduling

## 📞 Support

- **Documentation**: [Next.js Documentation](https://nextjs.org/docs)
- **Issues**: [GitHub Issues](https://github.com/mubinakib5/Decors-Digital/issues)
- **Email**: contact@decorsdigital.com

## 🔄 Changelog

### Version 1.0.0 (Current)
- ✅ Initial Next.js implementation
- ✅ Static export configuration
- ✅ SEO optimization
- ✅ Responsive design
- ✅ Calendly integration
- ✅ Scroll-to-top functionality
- ✅ Deployment configurations

---

**Made with ❤️ by Decor's Digital Team**

*Built with Next.js, Tailwind CSS, and Bootstrap*

## Internal operations workspace

Open `/admin/` and sign in through the existing NextAuth credentials provider.
The workspace uses the repository's existing MongoDB connection. Its operational
records live in `admin_system.ops_*`. Employee accounts live in
`decors_digital.users` with a workspace marker. The existing finance tracker
continues to use its original routes and collections.

| Role | Workspace access |
| --- | --- |
| Super admin | People, account provisioning and deactivation, attendance policy, all projects, payroll and legacy finance |
| HR manager | Employee directory, attendance, request decisions, leave entitlements, payroll review and approval, approved payslip email |
| Finance manager | Prepare and review payroll, record payments, download approved payroll |
| Project manager | Own clients and projects, assignment and review for managed projects |
| Employee | Personal attendance, requests and approved payslips, project boards for memberships, assigned task submission |

Direct messages are scoped to participants for all roles. The API resolves
workspace role and account status from MongoDB on every request. Legacy finance
continues to use its existing admin authorization. Public admin registration is
disabled on this branch. Review existing admin membership before rollout,
because accounts created before this change retain their existing access.

### Preview configuration

1. Use an isolated MongoDB deployment or a preview database user with access to
   separate preview storage. The application expects the database names
   `decors_digital` and `admin_system`, so use a separate cluster or isolated
   MongoDB project when production uses those same names. MongoDB must support
   transactions for leave approvals.
2. Set `MONGODB_URI`, `NEXTAUTH_SECRET` and `NEXTAUTH_URL` in the preview
   environment. Use the preview origin as `NEXTAUTH_URL`. Set
   `ADMIN_USERNAME` and `ADMIN_PASSWORD` for the preview bootstrap account.
   Set `JWT_SECRET` if exercising the legacy finance tracker. Use unrelated
   secrets for preview and production.
3. Run `node scripts/internal-operations-indexes.mjs` with the preview
   connection string. Sign in at `/admin/` and use People to provision the four
   workspace roles with unique work addresses and passwords. Give test users
   their credentials privately.
4. For approved payslip delivery, configure `EMAIL_USER`, `EMAIL_PASS` and
   optionally `EMAIL_FROM`. Use a test inbox when validating delivery.
   The administrator marks an address verified after checking ownership.
   If a delivery stays in Sending, reconcile it with the SMTP provider before
   resetting its status, since the provider may have accepted the message.

Attendance uses Dhaka time. Set the office start and grace period in Settings
to classify late arrivals. Approved WFH takes precedence over Late and Present.
Employees submit requests from the same screen, and HR enters chargeable
leave days during approval. Approval and the corresponding leave-balance
update are a single MongoDB transaction. Payroll stores BDT in integer poisha
and locks financial fields by design after creation. Managers must review
submitted work before completion. Chat refreshes every 12 seconds while
the Messages tab is visible.

### Scope and verification

This release covers the core workspace. Geofencing and office IP verification,
absence automation, leave cancellation and annual carry-forward, automatic
overtime valuation, automated payroll drafts and period-level processing,
finance ledger extensions, secure document uploads, project channels, and
scheduled notifications remain separate implementation work. The frontend
currently limits displayed history per section and has no archive pagination.
Existing finance records are outside the new workspace collections.

Run `node --test scripts/internal-operations.test.mjs` for role, task, payroll
and date rules. Run `npm run build` for the application build. Complete
authenticated browser, MongoDB, and SMTP verification with the isolated
environment before rolling out the workspace to employees.

### Employee self-registration

Employees open **Create an employee account** on the workspace sign-in page.
Employees confirm their work email from a single-use link. New registrations
appear in **People → Pending registrations**. HR or an administrator verifies
identity before approving a registration with a confirmed email. Approval enables the employee role and records
the reviewer. Applicants cannot choose a role. Contact information is
visible to the employee and authorized People staff.


### Task time, chat, attendance and payslip invoices

- Project managers set project dates and update task dates, assignees, supervisors,
  priorities and estimates. Timers record server timestamps. Stopping a timer
  writes the entry and removes the running timer in one transaction.
- The Time tab includes an administrator review queue. Manually logged minutes
  contribute to task totals after approval. Set `OPS_REVIEW_EMAIL` to receive
  an email when a manual entry is submitted.
- Workspace chat includes General, authorized project and client channels, and
  direct conversations. Attachment downloads apply the same access checks as
  messages. Each message can carry a single PDF, image, TXT or CSV up to 1 MB.
- In Settings, set scheduled workdays before using the absence colors. The
  calendar shows completed workdays at the configured target (seven hours by
  default), and distinguishes late arrivals, approved leave and absences.
- Generate the salary invoice on an approved or paid record. Salary email
  requires confirmed payment. Configure `PAYROLL_HR_EMAIL` and
  `PAYROLL_NO_REPLY_EMAIL` on the host before sending. The no-reply address
  must be provisioned to reject or discard inbound messages. Mail clients
  may still display a Reply button. The sent invoice retains the employee ID
  and Dhaka send date used for its number.
- Announcements are visible in the portal immediately. The admin screen
  sends email in batches and shows delivery status. If the sending tab is
  closed, use Continue email delivery to process the remaining queue.
- Email confirmation, payroll delivery and optional time-review email use
  `EMAIL_USER`, `EMAIL_PASS` and optionally `EMAIL_FROM`. Confirmation links
  expire after 24 hours. Set the deployment origin using `NEXTAUTH_URL`; Vercel
  previews use their deployment hostname.
