import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';

import { FileDropzoneComponent } from './file-dropzone.component';

function setup(disabled = false) {
  const emit = vi.fn();
  const zone = Object.assign(Object.create(FileDropzoneComponent.prototype), {
    disabled: () => disabled,
    fileSelected: { emit },
    dragging: signal(false),
  }) as FileDropzoneComponent;
  return { zone, emit };
}

function dragEvent(file: File | null) {
  return {
    preventDefault: vi.fn(),
    dataTransfer: { files: { item: () => file } },
  } as unknown as DragEvent;
}

describe('shared file dropzone', () => {
  it.each(['image/png', 'application/pdf'])('emits the same %s file on repeated selection', (type) => {
    const { zone, emit } = setup();
    const file = new File(['fixture'], 'attachment', { type });
    const picker = { files: { item: () => file }, value: 'selected' } as unknown as HTMLInputElement;

    zone.pick(picker);
    expect(picker.value).toBe('');
    zone.pick(picker);

    expect(emit.mock.calls).toEqual([[file], [file]]);
  });

  it('clears the highlight without emitting when a drag contains no files', () => {
    const { zone, emit } = setup();
    const event = dragEvent(null);
    zone.dragOver(event);
    expect(zone.dragging()).toBe(true);

    zone.drop(event);

    expect(event.preventDefault).toHaveBeenCalledTimes(2);
    expect(zone.dragging()).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it('keeps the highlight between children and clears it on leaving the upload area', () => {
    const { zone } = setup();
    const button = document.createElement('button');
    const child = document.createElement('span');
    button.append(child);
    zone.dragOver(dragEvent(null));

    zone.dragLeave({ currentTarget: button, relatedTarget: child } as unknown as DragEvent);
    expect(zone.dragging()).toBe(true);
    zone.dragLeave({ currentTarget: button, relatedTarget: document.body } as unknown as DragEvent);
    expect(zone.dragging()).toBe(false);
  });

  it('ignores file drops and picker events while the control is disabled', () => {
    const { zone, emit } = setup(true);
    const file = new File(['fixture'], 'logo.png', { type: 'image/png' });
    const event = dragEvent(file);
    zone.dragOver(event);
    zone.drop(event);
    zone.pick({ files: { item: () => file }, value: 'selected' } as unknown as HTMLInputElement);

    expect(event.preventDefault).toHaveBeenCalledTimes(2);
    expect(zone.dragging()).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });
});
