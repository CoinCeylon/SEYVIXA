import React, { useState } from 'react';
import { consoleUrl } from '../../lib/console';
import { Play, X } from 'lucide-react';
import { Link } from 'react-router-dom';

export const HeroSection: React.FC = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const logos = [
    { name: 'MAERSK', src: 'https://static.cube.dev/companies/maersk-dark.svg', height: 'h-5' },
    { name: 'WiX', src: 'https://static.cube.dev/companies/wix-dark.svg', height: 'h-6' },
    { name: 'Webflow', src: 'https://static.cube.dev/companies/webflow-dark.svg', height: 'h-5' },
    { name: 'Alcon', src: 'https://static.cube.dev/companies/alcon-dark.svg', height: 'h-5' },
    { name: 'tubi', src: 'https://static.cube.dev/companies/tubi-dark.svg', height: 'h-6' },
    { name: 'TESLA', src: 'https://static.cube.dev/companies/tesla-dark.svg', height: 'h-4' },
    { name: 'SPACEX', src: 'https://static.cube.dev/companies/spacex-dark.svg', height: 'h-4' },
    { name: 'welbee', src: 'https://static.cube.dev/companies/welbee-dark.svg', height: 'h-5' },
    { name: 'INTUIT', src: 'https://static.cube.dev/companies/intuit-grayscale.svg', height: 'h-5' },
    { name: 'SUFFOLK', src: 'https://static.cube.dev/companies/suffolk-dark.svg', height: 'h-5' },
    { name: 'Walmart', src: 'https://static.cube.dev/companies/walmart-grayscale.svg', height: 'h-5' },
    { name: 'zscaler', src: 'https://static.cube.dev/companies/zscaler-dark.svg', height: 'h-5' },
  ];

  return (
    <section className="w-full max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 flex flex-col items-center gap-10 text-left">
      
      {/* Top Heading Content (Exact Cube.dev 2-column flex layout) */}
      <div className="w-full flex flex-col gap-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 w-full">
          <div className="flex-1 max-w-[680px]">
            <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-extrabold tracking-[-0.035em] text-[#111118] leading-[1.08] text-balance">
              The agentic trust platform built on an authority layer
            </h1>
          </div>

          <div className="lg:max-w-[420px] pb-1 space-y-4">
            <p className="text-[17px] text-[#55555C] leading-[1.55] tracking-[-0.01em]">
              Security and execution control for both humans and AI agents — for your enterprise and your customers. One unified authority layer keeps every decision governed, private, and financially accountable.
            </p>
          </div>
        </div>

        {/* Buttons Row (Matching Cube.dev buttons exactly) */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a href={consoleUrl("/login?mode=signup")} className="cube-btn-primary">
            Get started
          </a>
          <a href="#diagram" className="cube-btn-secondary">
            Request a demo
          </a>
        </div>
      </div>

      {/* Video Trigger Card (Matching Cube.dev Hero Video) */}
      <div className="w-full relative">
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="w-full relative rounded-2xl overflow-hidden border border-[#E8E8EE] bg-[#111118] shadow-card group cursor-pointer aspect-video max-h-[640px] focus:outline-none focus:ring-2 focus:ring-[#61308C]"
          aria-label="Play the full SEYVIXA video"
        >
          <video
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.01]"
            src="https://static.cube.dev/videos/Cube_preview_v4.mp4"
            autoPlay
            muted
            loop
            playsInline
          />
          <div className="absolute inset-0 bg-black/15 group-hover:bg-black/5 transition-colors flex items-center justify-center">
            <div className="w-16 h-16 rounded-full bg-white/95 backdrop-blur-md text-[#111118] flex items-center justify-center shadow-2xl transition-all duration-200 group-hover:scale-110">
              <Play className="w-6 h-6 fill-current translate-x-0.5 text-[#111118]" />
            </div>
          </div>
        </button>
      </div>

      {/* Video Modal (Plays Cube_v9_2_sfx.mp4) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/85 backdrop-blur-md">
          <div className="relative w-full max-w-5xl bg-[#111118] rounded-2xl overflow-hidden border border-[#2B2B3E] shadow-2xl">
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 z-20 w-9 h-9 rounded-full bg-[#1F1F2E]/90 text-white flex items-center justify-center hover:bg-[#61308C] transition-colors"
              aria-label="Close video"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="aspect-video w-full bg-black">
              <video
                src="https://static.cube.dev/videos/Cube_v9_2_sfx.mp4"
                controls
                autoPlay
                className="w-full h-full object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Logo Strip (Exact Cube.dev Screenshot 1: "TRUSTED BY MODERN DATA TEAMS") */}
      <div className="w-full pt-10 pb-4 text-center">
        <div className="text-[12px] font-mono uppercase text-[#707074] tracking-[0.1em] mb-10 font-medium">
          TRUSTED BY MODERN DATA TEAMS
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-x-10 gap-y-8 items-center justify-items-center opacity-85 hover:opacity-100 transition-opacity">
          {logos.map((logo) => (
            <img
              key={logo.name}
              src={logo.src}
              alt={logo.name}
              className={`${logo.height} w-auto object-contain filter grayscale hover:grayscale-0 transition-all duration-200`}
              loading="lazy"
            />
          ))}
        </div>
      </div>

    </section>
  );
};
