import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../../src/App';

describe('App component baseline', () => {
  it('renders OmniPDF heading', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'OmniPDF' })).toBeInTheDocument();
  });
});
