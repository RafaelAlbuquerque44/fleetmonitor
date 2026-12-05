export function AmbientBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none transition-opacity duration-1000"
    >
      {/* Glow Orbs Flutuantes */}
      <div className="absolute -top-36 right-[-5%] size-[550px] sm:size-[700px] rounded-full bg-gradient-to-br from-[#c4f36b]/20 via-[#84ad45]/15 to-transparent blur-[120px] dark:from-[#c4f36b]/12 dark:via-[#557c26]/10 animate-ambient-1" />
      <div className="absolute top-[45%] -left-32 size-[450px] sm:size-[600px] rounded-full bg-gradient-to-tr from-[#557c26]/20 via-[#84ad45]/12 to-transparent blur-[130px] dark:from-[#557c26]/15 dark:via-[#c4f36b]/8 animate-ambient-2" />
      <div className="absolute -bottom-40 right-1/4 size-[400px] sm:size-[550px] rounded-full bg-gradient-to-t from-[#84ad45]/15 via-[#c4f36b]/10 to-transparent blur-[110px] dark:from-[#c4f36b]/8 dark:via-[#557c26]/6 animate-ambient-glow" />

      {/* Grid Tecnológico com Máscara Radial Suave */}
      <div
        className="absolute inset-0 bg-[linear-gradient(to_right,#00000007_1px,transparent_1px),linear-gradient(to_bottom,#00000007_1px,transparent_1px)] dark:bg-[linear-gradient(to_right,#ffffff06_1px,transparent_1px),linear-gradient(to_bottom,#ffffff06_1px,transparent_1px)] bg-[size:36px_36px]"
        style={{
          maskImage: "radial-gradient(ellipse 80% 60% at 50% 15%, black 40%, transparent 95%)",
          WebkitMaskImage: "radial-gradient(ellipse 80% 60% at 50% 15%, black 40%, transparent 95%)",
        }}
      />

      {/* Linha de feixe de luz sutil no topo */}
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#84ad45]/30 to-transparent dark:via-[#c4f36b]/35" />
    </div>
  );
}
