import React from 'react';
import dynamic from 'next/dynamic';
import HeroSection from '../components/landing/HeroSection';
import StatsSection from '../components/landing/StatsSection';
import AgentsSection from '../components/landing/AgentsSection';

const FeaturesSection = dynamic(() => import('../components/landing/FeaturesSection'));
const HowItWorksSection = dynamic(() => import('../components/landing/HowItWorksSection'));
const InteractiveScanner = dynamic(() => import('../components/landing/InteractiveScanner'));
const ArchitectureSection = dynamic(() => import('../components/landing/ArchitectureSection'));
const AuditStudioSection = dynamic(() => import('../components/landing/AuditStudioSection'));
const ReportsSection = dynamic(() => import('../components/landing/ReportsSection'));
const FaqSection = dynamic(() => import('../components/landing/FaqSection'));
const CtaSection = dynamic(() => import('../components/landing/CtaSection'));

export default function LandingPage() {
  return (
    <div className="relative w-full min-h-screen bg-[#f7f7f6] dark:bg-[#0e0e0e] text-slate-800 dark:text-slate-100 overflow-x-hidden">
      <HeroSection />
      <StatsSection />
      <AgentsSection />
      <FeaturesSection />
      <HowItWorksSection />
      <InteractiveScanner />
      <ArchitectureSection />
      <AuditStudioSection />
      <ReportsSection />
      <FaqSection />
      <CtaSection />
    </div>
  );
}
