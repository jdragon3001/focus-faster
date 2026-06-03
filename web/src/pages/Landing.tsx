import { useEffect } from 'react';
import { LandingNav } from '../components/landing/LandingNav';
import { HeroSection } from '../components/landing/HeroSection';
import { HowItWorks } from '../components/landing/HowItWorks';
import { VoiceCommands } from '../components/landing/VoiceCommands';
import { AISection } from '../components/landing/AISection';
import { FeatureGrid } from '../components/landing/FeatureGrid';
import { CTASection } from '../components/landing/CTASection';
import { LandingFooter } from '../components/landing/LandingFooter';

export function Landing() {
  useEffect(() => {
    document.documentElement.classList.remove('dark');
    document.body.style.overflow = 'auto';
    document.body.style.backgroundColor = 'white';

    return () => {
      document.body.style.overflow = '';
      document.body.style.backgroundColor = '';
      document.documentElement.classList.add('dark');
    };
  }, []);

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <LandingNav />
      <HeroSection />
      <HowItWorks />
      <VoiceCommands />
      <AISection />
      <FeatureGrid />
      <CTASection />
      <LandingFooter />
    </div>
  );
}
