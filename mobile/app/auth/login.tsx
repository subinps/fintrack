import React from 'react';
import { AuthFlowScreen } from '../../src/features/auth/AuthFlowScreen';

export default function Login() {
  return <AuthFlowScreen initialMode="login" />;
}
