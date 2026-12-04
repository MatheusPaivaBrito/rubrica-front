import { Component, input, output, signal } from '@angular/core';

@Component({
  selector: 'app-file-dropzone',
  standalone: true,
  template: `
    <input #picker class="sr-only" tabindex="-1" type="file"
      [attr.aria-label]="label()" [accept]="accept()" [disabled]="disabled()" (change)="pick(picker)" />
    <button type="button" class="dropzone"
      [class.has-file]="hasFile()" [class.dragging]="dragging()" [disabled]="disabled()"
      (click)="picker.click()" (dragover)="dragOver($event)" (dragleave)="dragLeave($event)" (drop)="drop($event)">
      <span class="dropzone-icon" aria-hidden="true">⇧</span>
      <ng-content />
    </button>
    @if (hasFile() && removeLabel(); as action) {
      <button type="button" class="button secondary dropzone-remove" [disabled]="disabled()"
        (click)="fileRemoved.emit()">{{ action }}</button>
    }
  `,
  styles: [`:host { display: block; min-width: 0; position: relative; }
    :host:has(.dropzone-remove) .dropzone { padding-bottom: 3.5rem; }
    .dropzone-remove { position: absolute; bottom: .7rem; right: .7rem; font-size: .85rem; }`],
})
export class FileDropzoneComponent {
  readonly label = input.required<string>();
  readonly accept = input.required<string>();
  readonly disabled = input(false);
  readonly hasFile = input(false);
  readonly removeLabel = input<string | null>(null);
  readonly fileRemoved = output<void>();
  readonly fileSelected = output<File>();
  readonly dragging = signal(false);

  pick(picker: HTMLInputElement): void {
    const file = picker.files?.item(0);
    picker.value = '';
    if (file && !this.disabled()) this.fileSelected.emit(file);
  }

  dragOver(event: DragEvent): void {
    event.preventDefault();
    if (!this.disabled()) this.dragging.set(true);
  }

  dragLeave(event: DragEvent): void {
    const target = event.currentTarget as HTMLElement;
    if (!(event.relatedTarget instanceof Node) || !target.contains(event.relatedTarget)) {
      this.dragging.set(false);
    }
  }

  drop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files.item(0);
    if (file && !this.disabled()) this.fileSelected.emit(file);
  }
}
