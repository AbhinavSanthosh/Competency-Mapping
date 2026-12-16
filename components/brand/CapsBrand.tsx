import Image from 'next/image';

type CapsBrandProps = {
  className?: string;
  priority?: boolean;
};

export function CapsLogo({ className = 'h-10 w-auto', priority = false }: CapsBrandProps) {
  return (
    <Image
      src="/CAPS_logo.png"
      alt="CAPS"
      width={1600}
      height={444}
      priority={priority}
      unoptimized
      className={className}
    />
  );
}

export function CapsIcon({ className = 'h-9 w-9', priority = false }: CapsBrandProps) {
  return (
    <Image
      src="/ICON.png"
      alt="CAPS"
      width={500}
      height={500}
      priority={priority}
      unoptimized
      className={className}
    />
  );
}
