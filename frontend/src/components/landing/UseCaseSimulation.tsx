import React from 'react';

export const UseCaseSimulation: React.FC = () => {
  return (
    <section
      id="usecase"
      className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-20 lg:py-28 text-center text-[#111118] relative"
    >
      <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        {/* Section Heading */}
        <div className="max-w-3xl mx-auto space-y-4">
          <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-[-0.03em] text-[#111118] leading-[1.15]">
            Give an AI agent a task. <br />
            Keep authority in your hands.
          </h2>
          <p className="text-[17px] text-[#55555C] leading-[1.55] max-w-2xl mx-auto">
            Example: a guesthouse owner asks the Procurement Agent to buy linen. The gateway checks the request against the owner's grants and budget. Only after the owner signs does the gateway act. Illustrative diagram.
          </p>
        </div>

        {/* Animated SEYVIXA Trust Workflow SVG */}
        <div className="w-full max-w-[1160px] mx-auto pt-2">
          <img loading="lazy" decoding="async"
            src="/seyvixa-logo-flow.svg"
            alt="SEYVIXA trust workflow: AI agent propose, Owner approval, SEYVIXA trust gateway, AI models, and Cardano & Midnight settlement"
            className="w-full h-auto block mx-auto"
          />
        </div>
      </div>
    </section>
  );
};
