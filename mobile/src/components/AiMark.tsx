import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

export interface AiMarkProps {
  size?: number;
  color?: string;
}

/**
 * Signature geometric Fynd Money AI emblem (4-point prism star + orbital ledger arc).
 */
export function AiMark({ size = 20, color = '#FFFFFF' }: AiMarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle
        cx="12"
        cy="12"
        r="9"
        stroke={color}
        strokeWidth="1.4"
        strokeDasharray="40 16"
        strokeLinecap="round"
        opacity={0.46}
      />
      <Path
        d="M12 4.2L13.95 10.05L19.8 12L13.95 13.95L12 19.8L10.05 13.95L4.2 12L10.05 10.05L12 4.2Z"
        fill={color}
      />
      <Circle cx="18.3" cy="5.7" r="1.35" fill={color} opacity={0.9} />
    </Svg>
  );
}
