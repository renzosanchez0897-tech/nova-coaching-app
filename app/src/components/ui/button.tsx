import type { ButtonHTMLAttributes } from 'react';
import { buttonBase, buttonVariants } from './classes';

export type ButtonVariant = keyof typeof buttonVariants;

export function Button({
  variant = 'primary',
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button className={`${buttonBase} ${buttonVariants[variant]} ${className}`} {...rest} />;
}
