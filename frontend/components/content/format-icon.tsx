import {
  FileText,
  Linkedin,
  Twitter,
  Instagram,
  Quote,
  Mail,
  ListVideo,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

const MAP: Record<string, LucideIcon> = {
  FileText,
  Linkedin,
  Twitter,
  Instagram,
  Quote,
  Mail,
  ListVideo,
};

export function FormatIcon({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const Icon = MAP[name] ?? Sparkles;
  return <Icon className={className} />;
}
