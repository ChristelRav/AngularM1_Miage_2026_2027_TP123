import { Component, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent } from '../icon/icon';

/**
 * Last step of the three creation tools of the Music Lab: the title of the new track and the
 * "Enregistrer dans mes créations" button. The parent tool does the saving and gives the state back.
 */
@Component({
  selector: 'app-lab-save-form',
  imports: [FormsModule, IconComponent],
  templateUrl: './lab-save-form.html',
  styleUrl: './lab-save-form.css',
})
export class LabSaveFormComponent {
  /** Title proposed to the user (e.g. "Découpage de Hotel California"). */
  readonly defaultTitle = input.required<string>();
  readonly saving = input(false);
  readonly disabled = input(false);
  /** Message of the last attempt: success (green) or error (red). */
  readonly result = input<{ ok: boolean; message: string } | null>(null);
  readonly save = output<string>();

  readonly title = signal('');

  constructor() {
    // A new result to save gets the proposed title again.
    effect(() => this.title.set(this.defaultTitle()));
  }

  submit(): void {
    const title = this.title().replace(/\s+/g, ' ').trim();
    if (!title || this.saving() || this.disabled()) return;
    this.save.emit(title);
  }
}
