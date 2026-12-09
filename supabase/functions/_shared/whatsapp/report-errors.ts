export type ReportStage = 'data' | 'pdf' | 'upload' | 'delivery';
export function reportFailure(stage: ReportStage, error: unknown): Error {
  return Object.assign(error instanceof Error ? error : new Error('Report failed'), { reportStage: stage });
}
export function reportFailureStage(error: unknown): ReportStage {
  return (error as { reportStage?: ReportStage } | null)?.reportStage ?? 'data';
}
export function reportFailureMessage(error: unknown): string {
  if (error instanceof Error && error.message.startsWith('Report exceeds')) return error.message;
  const stage = reportFailureStage(error);
  return stage === 'data' ? 'Report data could not be retrieved. Try again or contact your controller.'
    : stage === 'pdf' ? 'The PDF could not be generated. Try again or contact your controller.'
    : stage === 'upload' ? 'WhatsApp could not upload the PDF. Please try again.'
    : 'WhatsApp did not accept the document for delivery. Please try again.';
}