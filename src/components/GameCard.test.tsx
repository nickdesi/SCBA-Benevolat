import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Game } from '../types';
import GameCard from './GameCard';

vi.mock('../hooks/useAvatars', () => ({
  useAvatars: () => ({ getAvatar: () => undefined }),
}));

vi.mock('../hooks/useCarpoolContacts', () => ({
  useCarpoolContacts: () => ({}),
}));

const game: Game = {
  id: 'test-game',
  team: 'U13',
  opponent: 'Club visiteur',
  date: 'Samedi 14 novembre 2026',
  dateISO: '2026-11-14',
  time: '11:00',
  location: 'Gymnase',
  isHome: true,
  roles: [{ id: 'table', name: 'Table', capacity: 1, volunteers: ['Bénévole'] }],
};

const renderCard = (match: Game) =>
  renderToStaticMarkup(
    <GameCard
      game={match}
      isAdmin={false}
      isEditing={false}
      onVolunteer={() => {}}
      onRemoveVolunteer={() => {}}
      onUpdateVolunteer={() => {}}
      onAddCarpool={() => {}}
      onRemoveCarpool={() => {}}
      onEditRequest={() => {}}
      onCancelEdit={() => {}}
      onDeleteRequest={() => {}}
      onUpdateRequest={() => {}}
    />,
  );

describe('GameCard celebration', () => {
  it('only celebrates home games with all volunteer roles filled', () => {
    expect(renderCard(game)).toContain('class="garland"');
    expect(renderCard({ ...game, roles: [] })).not.toContain('class="garland"');
    expect(
      renderCard({
        ...game,
        roles: [{ ...game.roles[0], volunteers: [] }],
      }),
    ).not.toContain('class="garland"');
  });

  it('does not celebrate away games, whether their roles are empty or filled', () => {
    expect(renderCard({ ...game, isHome: false, roles: [] })).not.toContain('class="garland"');
    expect(renderCard({ ...game, isHome: false })).not.toContain('class="garland"');
  });
});

describe('GameCard team logos', () => {
  it('renders both team logos unclipped without zoom scaling', () => {
    const html = renderCard({
      ...game,
      opponentLogo: 'https://api.ffbb.com/assets/11111111-2222-3333-4444-555555555555',
    });

    expect(html).toContain('src="/logo-scba.webp"');
    expect(html).toContain('src="/api/v1/assets/11111111-2222-3333-4444-555555555555"');
    expect(html).toContain('object-contain');
    expect(html).not.toContain('scale-135');
    expect(html).toContain('p-1.5');
  });

  it('places rank badges below logo containers so they never overlap logos', () => {
    const html = renderCard({
      ...game,
      competition: 'Championnat RM2',
      teamRank: 1,
      opponentRank: 3,
    });

    expect(html).toContain('top-full mt-1');
    expect(html).toContain('mb-6');
    expect(html).not.toContain('-bottom-1.5');
  });
});
