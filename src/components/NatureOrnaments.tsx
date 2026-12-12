export function MountainForestSilhouette({
  className = '',
  opacity = 0.16,
}: {
  className?: string;
  opacity?: number;
}) {
  return (
    <svg
      viewBox="0 0 1200 220"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={className}
      style={{ opacity }}
    >
      {/* Lapisan Pegunungan Belakang */}
      <path
        d="M0 170L135 92L255 142L410 56L565 130L730 44L895 124L1045 72L1200 148V220H0V170Z"
        fill="currentColor"
        fillOpacity="0.45"
      />
      {/* Lapisan Pegunungan Depan */}
      <path
        d="M0 192L180 128L330 168L510 98L670 162L840 104L1010 158L1200 118V220H0V192Z"
        fill="currentColor"
        fillOpacity="0.7"
      />
      {/* Siluet Pepohonan Pinus Halus */}
      <path
        d="M52 220L64 176L76 220H52ZM84 220L98 164L112 220H84ZM120 220L130 184L140 220H120ZM282 220L294 178L306 220H282ZM312 220L326 168L340 220H312ZM868 220L880 174L892 220H868ZM902 220L918 158L934 220H902ZM942 220L954 182L966 220H942ZM1092 220L1106 168L1120 220H1092ZM1128 220L1140 180L1152 220H1128Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function PineCrestDivider({ className = '' }: { className?: string }) {
  return (
    <div className={`flex items-center gap-3 ${className}`} aria-hidden="true">
      <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#C89B3C]/45 to-[#C89B3C]/70" />
      <svg
        width="20"
        height="14"
        viewBox="0 0 20 14"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="text-[#C89B3C] shrink-0"
      >
        <path d="M1 13L7 4L11.5 10L14.5 6L19 13H1Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
      <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#C89B3C]/45 to-[#C89B3C]/70" />
    </div>
  );
}
