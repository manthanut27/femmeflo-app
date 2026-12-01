import React from 'react';

interface FaceVerificationGateProps {
  children: React.ReactNode;
}

/**
 * Selfie verification is strictly scoped to duty shift (attendance start/end)
 * rather than gating general app launch.
 */
export function FaceVerificationGate({ children }: FaceVerificationGateProps) {
  return <>{children}</>;
}
