import React from 'react';
import { useApp } from '../../context/AppContext';
import {
  ShoppingBag,
  Zap,
  Wrench,
  ShieldCheck,
  HeartHandshake,
  MapPin,
  Quote,
  HelpCircle,
  Store,
} from 'lucide-react';
import founderImg from '../../assets/founder-abk.png';

const ABOUT_FAQS = [
  {
    q: 'Who is the founder and CEO of ShopIndia?',
    a: 'ShopIndia’s founder and CEO is Basheer, also known as Abdul Basheer Khan (ABK).',
  },
  {
    q: 'Does ShopIndia own the products sold by local shops?',
    a: 'ShopIndia operates as a marketplace facilitator. Participating sellers list and supply their own products and remain responsible for their stock, pricing and order preparation, subject to the applicable seller terms.',
  },
  {
    q: 'How can a local shop join ShopIndia?',
    a: 'Local sellers can express interest through ShopIndia’s official channels when seller onboarding is available in their area. Onboarding is subject to eligibility, verification and local availability.',
    ctaLabel: 'Register as a Seller →',
    ctaHref: '/vendor/register',
  },
];

export const AboutUsPage: React.FC = () => {
  const { navigateTo, setCurrentVertical } = useApp();

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-12">
        {/* Hero / Who We Are Section */}
        <div className="text-center space-y-5">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold tracking-wide uppercase">
            Who We Are · About ShopIndia
          </div>
          <h1 className="text-3xl sm:text-5xl font-black text-slate-900 tracking-tight">
            Local businesses deserve to be seen.
          </h1>
          <div className="max-w-3xl mx-auto space-y-3 text-sm sm:text-base text-slate-600 leading-relaxed">
            <p>
              ShopIndia is a local-commerce marketplace built to connect customers with neighbourhood shops, products and services. We believe finding what you need should be convenient—and choosing local should be easier.
            </p>
            <p>
              Our platform is designed to help independent sellers reach more customers while giving people a simple way to discover everyday products and useful services in their area.
            </p>
            <p>
              Our ambition is Pan-India. Our journey begins with a focused local launch in <strong className="text-slate-800">Tumakuru, Karnataka</strong>, and will grow area by area as operations and services become available.
            </p>
          </div>
          <div className="pt-1">
            <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-900 text-white text-xs sm:text-sm font-extrabold tracking-wide shadow-sm">
              <Store className="w-3.5 h-3.5 text-amber-400" />
              ShopIndia — Shop Local. Live Better.
            </span>
          </div>
        </div>

        {/* Founder & CEO Spotlight */}
        <section className="bg-slate-900 text-white rounded-3xl p-6 sm:p-10 shadow-xl border border-slate-800 overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Founder Portrait & Identity */}
            <div className="lg:col-span-4 flex flex-col items-center lg:items-start text-center lg:text-left space-y-4">
              <div className="w-56 sm:w-64 lg:w-full aspect-square rounded-2xl overflow-hidden border-2 border-white/15 shadow-lg bg-slate-800">
                <img
                  src={founderImg}
                  alt="Abdul Basheer Khan (ABK), Founder & CEO of ShopIndia"
                  className="w-full h-full object-cover object-top"
                />
              </div>
              <div className="space-y-1">
                <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  Founder &amp; CEO – ShopIndia
                </span>
                <h3 className="text-xl font-black text-white">Abdul Basheer Khan</h3>
                <p className="text-xs font-semibold text-slate-300">Also known as ABK</p>
              </div>
            </div>

            {/* Vision & Founder Message */}
            <div className="lg:col-span-8 space-y-5 text-left">
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-amber-300 text-[11px] font-bold uppercase tracking-wider">
                  The person behind the vision
                </span>
                <h2 className="text-2xl sm:text-4xl font-black tracking-tight text-white">
                  Building local. Thinking India.
                </h2>
              </div>

              <div className="space-y-3 text-xs sm:text-sm text-slate-200 leading-relaxed">
                <p>
                  Basheer is building ShopIndia around a simple ambition: bring customers, neighbourhood businesses and local work opportunities closer through one connected marketplace.
                </p>
                <p>
                  ShopIndia aims to help local sellers reach more customers, make everyday shopping more convenient and create opportunities for delivery riders and neighbourhood businesses as the platform grows.
                </p>
              </div>

              <blockquote className="bg-white/5 border border-white/10 rounded-2xl p-5 sm:p-6 space-y-3">
                <Quote className="w-6 h-6 text-amber-400" />
                <p className="text-xs sm:text-sm text-slate-100 leading-relaxed italic">
                  “ShopIndia is more than a shopping platform. It is an effort to create a stronger connection between local businesses, customers and people looking for opportunities. I believe technology should create opportunities for everyone, not just large businesses. Our goal is to help local sellers grow, make everyday shopping easier and build an ecosystem where communities can grow together. We are starting with a vision for India and building it one step at a time.”
                </p>
                <footer className="text-xs font-extrabold text-amber-300">
                  — Basheer, Founder &amp; CEO
                </footer>
              </blockquote>
            </div>
          </div>
        </section>

        {/* 3 Unified Verticals */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Vertical 1 */}
          <div className="bg-white rounded-3xl p-8 border border-slate-200 shadow-xs flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-black text-slate-900">ShopIndia (E-Commerce)</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Connects consumers with verified manufacturers, brands, and traditional retailers across India with reliable nationwide shipping across 28,000+ pincodes.
              </p>
            </div>
            <button
              onClick={() => { setCurrentVertical('shop'); navigateTo('home'); }}
              className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
            >
              Explore ShopIndia →
            </button>
          </div>

          {/* Vertical 2 */}
          <div className="bg-white rounded-3xl p-8 border border-slate-200 shadow-xs flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                <Zap className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-black text-slate-900">Quick Shopping (Hyperlocal)</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Lightning-fast 10 to 20 minute delivery of fresh groceries, produce, milk, and household essentials fulfilled directly from neighborhood kirana stores and dark stores.
              </p>
            </div>
            <button
              onClick={() => { setCurrentVertical('quick'); navigateTo('home'); }}
              className="text-xs font-bold text-amber-600 hover:text-amber-800 flex items-center gap-1 cursor-pointer"
            >
              Explore Quick 10-Min →
            </button>
          </div>

          {/* Vertical 3 */}
          <div className="bg-white rounded-3xl p-8 border border-slate-200 shadow-xs flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-600 flex items-center justify-center">
                <Wrench className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-black text-slate-900">Services</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Doorstep professional services including AC installation, repair, appliance diagnostics, plumbing, and electrical works executed by verified and background-checked technicians.
              </p>
            </div>
            <button
              onClick={() => { setCurrentVertical('services'); navigateTo('home'); }}
              className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
            >
              Book Home Services →
            </button>
          </div>
        </div>

        {/* Our Core Values */}
        <div className="bg-white rounded-3xl p-8 sm:p-10 border border-slate-200 space-y-8">
          <div className="text-center max-w-xl mx-auto space-y-2">
            <h3 className="text-2xl font-black text-slate-900">Why ShopIndia?</h3>
            <p className="text-xs text-slate-500">Built to empower both local sellers and everyday consumers.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-800 flex items-center justify-center mx-auto">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h4 className="font-bold text-sm text-slate-900">Fair to Merchants</h4>
              <p className="text-xs text-slate-500">We never squeeze merchant prices. Sellers get 100% of their base listing price with zero hidden margin cuts.</p>
            </div>

            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-800 flex items-center justify-center mx-auto">
                <HeartHandshake className="w-6 h-6" />
              </div>
              <h4 className="font-bold text-sm text-slate-900">Fair to Riders</h4>
              <p className="text-xs text-slate-500">Transparent delivery pay formulas ensure delivery partners and technicians earn a dignified, guaranteed wage.</p>
            </div>

            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-800 flex items-center justify-center mx-auto">
                <MapPin className="w-6 h-6" />
              </div>
              <h4 className="font-bold text-sm text-slate-900">Locally Anchored</h4>
              <p className="text-xs text-slate-500">Launching locally in Tumakuru, Karnataka, and growing area by area across India with customer-first care.</p>
            </div>
          </div>
        </div>

        {/* Frequently Asked Questions */}
        <section className="bg-white rounded-3xl p-8 sm:p-10 border border-slate-200 space-y-6">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-900">Frequently Asked Questions</h3>
              <p className="text-xs text-slate-500">Everything you should know about ShopIndia and our marketplace model.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {ABOUT_FAQS.map((faq) => (
              <div
                key={faq.q}
                className="p-5 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col justify-between space-y-3"
              >
                <div className="space-y-2">
                  <h4 className="text-sm font-black text-slate-900 leading-snug">{faq.q}</h4>
                  <p className="text-xs text-slate-600 leading-relaxed">{faq.a}</p>
                </div>
                {faq.ctaHref && (
                  <a
                    href={faq.ctaHref}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 pt-1"
                  >
                    {faq.ctaLabel}
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Back to Home CTA */}
        <div className="text-center pt-2">
          <button
            onClick={() => navigateTo('home')}
            className="text-xs font-bold text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
          >
            ← Return to Storefront
          </button>
        </div>
      </div>
    </div>
  );
};
