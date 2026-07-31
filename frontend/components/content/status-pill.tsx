import { Check, Clock, Loader2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { ContentStatus } from '@/lib/types';

export function StatusPill({ status }: { status: ContentStatus }) {
  switch (status) {
    case 'ready':
      return (
        <Badge variant="success">
          <Check className="h-3 w-3" /> Ready
        </Badge>
      );
    case 'generating':
      return (
        <Badge variant="warning">
          <Loader2 className="h-3 w-3 animate-spin" /> Generating
        </Badge>
      );
    case 'pending':
      return (
        <Badge variant="secondary">
          <Clock className="h-3 w-3" /> Queued
        </Badge>
      );
    case 'failed':
      return (
        <Badge variant="destructive">
          <X className="h-3 w-3" /> Failed
        </Badge>
      );
    default:
      return null;
  }
}
