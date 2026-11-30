import { Component, computed, ElementRef, HostListener, inject, input, model, signal } from '@angular/core';
import { Category, CATEGORY_GROUPS } from '../../models/category.model';
import { IconComponent } from '../icon/icon';

/**
 * Multi-select category filter: a dropdown with checkboxes (searchable, grouped by type,
 * with the number of the user's tracks in each category) and the active filters as removable chips.
 * An empty `selectedIds` means "Toutes les catégories". `selectedIds` is two-way bound.
 */
@Component({
  selector: 'app-category-filter',
  imports: [IconComponent],
  templateUrl: './category-filter.html',
  styleUrl: './category-filter.css',
})
export class CategoryFilterComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Active categories loaded by the parent (`GET /api/categories`). */
  readonly categories = input.required<Category[]>();
  /** Number of the user's tracks per category id, shown next to each option (optional). */
  readonly counts = input<Readonly<Record<string, number>>>({});
  readonly selectedIds = model<string[]>([]);
  readonly disabled = input(false);

  readonly open = signal(false);
  readonly query = signal('');

  private readonly selectedSet = computed(() => new Set(this.selectedIds()));

  /** Selected categories in selection order (the chips), ignoring ids no longer active. */
  readonly selected = computed(() => {
    const byId = new Map(this.categories().map((category) => [category._id, category]));
    return this.selectedIds()
      .map((id) => byId.get(id))
      .filter((category): category is Category => !!category);
  });

  /** Options grouped by type; within a group, used categories first, then by name. */
  readonly groups = computed(() => {
    const query = normalize(this.query().trim());
    const counts = this.counts();
    return CATEGORY_GROUPS.map((group) => ({
      ...group,
      options: this.categories()
        .filter((category) => category.type === group.type)
        .filter((category) => !query || normalize(category.name).includes(query))
        .sort((a, b) => Number(!counts[a._id]) - Number(!counts[b._id]) || a.name.localeCompare(b.name)),
    })).filter((group) => group.options.length);
  });

  readonly triggerLabel = computed(() => {
    const selected = this.selected();
    if (!selected.length) return 'Toutes les catégories';
    if (selected.length === 1) return selected[0].name;
    return `${selected.length} catégories`;
  });

  isSelected(category: Category): boolean {
    return this.selectedSet().has(category._id);
  }

  count(category: Category): number {
    return this.counts()[category._id] ?? 0;
  }

  toggleOpen(): void {
    if (this.disabled()) return;
    this.open.update((open) => !open);
    if (!this.open()) this.query.set('');
  }

  toggle(category: Category): void {
    if (this.disabled()) return;
    this.selectedIds.update((ids) =>
      ids.includes(category._id) ? ids.filter((id) => id !== category._id) : [...ids, category._id],
    );
  }

  remove(category: Category): void {
    if (!this.disabled()) this.selectedIds.update((ids) => ids.filter((id) => id !== category._id));
  }

  /** "Toutes les catégories" and "Réinitialiser": back to the global view. */
  clear(): void {
    if (!this.disabled() && this.selectedIds().length) this.selectedIds.set([]);
  }

  close(): void {
    this.open.set(false);
    this.query.set('');
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  @HostListener('keydown.escape')
  onEscape(): void {
    if (this.open()) {
      this.close();
      this.host.nativeElement.querySelector<HTMLButtonElement>('.trigger')?.focus();
    }
  }
}

/** Case- and accent-insensitive search ("electro" finds "Électro"). */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
