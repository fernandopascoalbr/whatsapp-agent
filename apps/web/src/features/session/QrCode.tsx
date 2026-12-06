/**
 * Quadrado entre 240 e 264 px, com margem. Exceção às cores dos tokens: o fundo desta área é branco
 * fixo e não configurável, para o celular ler o QR code com qualquer tema (FR-012, FR-017).
 */
export function QrCode({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="mx-auto w-fit max-w-full rounded-md border border-border bg-[#ffffff] p-2">
      <img src={src} alt={alt} width={264} height={264} className="block aspect-square h-auto w-[264px] max-w-full" />
    </div>
  );
}
