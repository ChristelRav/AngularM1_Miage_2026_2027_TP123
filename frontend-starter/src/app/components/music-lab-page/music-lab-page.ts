import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router } from '@angular/router';
import { IconComponent, IconName } from '../../shared/components/icon/icon';
import { Track } from '../../shared/models/track.model';
import { LabCreationsComponent } from '../lab-creations/lab-creations';
import { LabMixerComponent } from '../lab-mixer/lab-mixer';
import { LabRecorderComponent } from '../lab-recorder/lab-recorder';
import { LabTrimmerComponent } from '../lab-trimmer/lab-trimmer';

export type LabToolId = 'superposition' | 'decoupage' | 'enregistrement';

export interface LabTool {
  id: LabToolId;
  title: string;
  icon: IconName;
  description: string;
}

/**
 * Music Lab: a home with one card per tool (superposition, cut, recording). A click opens that tool,
 * alone, in its own space; "Tous les outils" (or the browser's back button) returns to the cards.
 * The open tool is kept in the URL (`/music-lab?outil=decoupage`). "Mes créations" stays under both views.
 * Every tool creates a new track in the existing `tracks` collection (sourceType CREATED).
 */
@Component({
  imports: [IconComponent, LabMixerComponent, LabTrimmerComponent, LabRecorderComponent, LabCreationsComponent],
  templateUrl: './music-lab-page.html',
  styleUrl: './music-lab-page.css',
})
export class MusicLabPageComponent {
  private readonly snackBar = inject(MatSnackBar);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly creations = viewChild.required(LabCreationsComponent);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly tools: readonly LabTool[] = [
    {
      id: 'superposition',
      title: 'Superposition',
      icon: 'list-music',
      description: 'Superposez plusieurs musiques de votre bibliothèque, réglez le volume et le départ de chacune.',
    },
    {
      id: 'decoupage',
      title: 'Découpage',
      icon: 'scissors',
      description: 'Gardez le passage que vous voulez d’une musique, à la seconde près, sur sa forme d’onde.',
    },
    {
      id: 'enregistrement',
      title: 'Enregistrement',
      icon: 'mic',
      description: 'Enregistrez votre guitare ou tout autre instrument avec le micro, puis gardez la prise.',
    },
  ];

  /** Tool shown, or null for the home with the cards. */
  readonly active = signal<LabToolId | null>(null);
  readonly activeTool = computed(() => this.tools.find((tool) => tool.id === this.active()) ?? null);

  constructor() {
    const subscription = this.route.queryParamMap.subscribe((params) => {
      const previous = this.active();
      const id = params.get('outil');
      const next = this.tools.some((tool) => tool.id === id) ? (id as LabToolId) : null;
      if (next === previous) return;
      this.active.set(next);
      // Keyboard and screen readers: focus the tool that opened, or the card that was left.
      afterNextRender(() => this.moveFocus(next, previous), { injector: this.injector });
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  open(id: LabToolId): void {
    this.setTool(id);
  }

  back(): void {
    this.setTool(null);
  }

  /** A tool saved a new creation: it appears at once in "Mes créations". */
  onSaved(track: Track): void {
    this.creations().reload();
    this.snackBar.open(`« ${track.title} » est dans vos créations.`, 'OK', { duration: 4000, panelClass: 'snack-success' });
  }

  /** The URL holds the open tool: the browser's back button returns to the cards. */
  private setTool(id: LabToolId | null): void {
    this.router
      .navigate([], { relativeTo: this.route, queryParams: { outil: id }, queryParamsHandling: 'merge' })
      .then((navigated) => {
        // Not routed (e.g. isolated test): change the view directly.
        if (!navigated && this.active() !== id) this.active.set(id);
      })
      .catch((error: unknown) => {
        console.error('[MusicLab] Navigation impossible', error);
        this.active.set(id);
      });
  }

  private moveFocus(next: LabToolId | null, previous: LabToolId | null): void {
    const target = next
      ? this.host.querySelector<HTMLElement>('#lab-workspace-title')
      : previous
        ? this.host.querySelector<HTMLElement>(`[data-tool="${previous}"]`)
        : null;
    target?.focus({ preventScroll: !next });
    if (next) this.host.querySelector('.workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
