import { describe, expect, it } from 'vitest';

import { Textarea } from './textarea';

describe('Textarea', () => {
  it('長い非改行文字列でも横にはみ出さないためのクラスを維持する', () => {
    const element = Textarea({ className: 'custom-class' });
    const className = element.props.className as string;

    expect(className).toContain('min-w-0');
    expect(className).toContain('[overflow-wrap:anywhere]');
    expect(className).toContain('break-words');
    expect(className).toContain('overflow-x-hidden');
    expect(className).not.toContain('field-sizing-content');
    expect(className).toContain('custom-class');
  });
});
