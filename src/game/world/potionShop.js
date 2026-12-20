import { Save } from '../../core/save.js';

const SHOP_CYCLE = [
  { id: 'pot1', label: '1 Poción de Vida', cost: 45, buy: () => Save.addPotion(1) },
  { id: 'pot5', label: 'Pack x5 Pociones de Vida', cost: 195, buy: () => Save.addPotion(5) },
  { id: 'xp150', label: 'Elixir de Sabiduría (+150 XP)', cost: 260, buy: (scene) => { Save.addRpgXp(150); scene.recalcStats(true); } },
];

export function openPotionMarket(scene) {
  const coins = Save.data.coins || 0;
  // Si tiene menos de 20 monedas, abre inventario; si tiene oro, compra el mejor artículo disponible o cicla ofertas
  if (coins < 45) {
    scene.app.ui.toast(`Mercado: Necesitas al menos 45 monedas para comprar pociones (tienes ${coins}).`, 'warn', 4200);
    scene.app.ui.openEquipment(scene);
    return;
  }

  scene._shopIdx = ((scene._shopIdx || 0) + 1) % SHOP_CYCLE.length;
  // Buscar una oferta que pueda pagar
  let item = SHOP_CYCLE[scene._shopIdx];
  if (coins < item.cost) item = SHOP_CYCLE[0];

  if (!Save.spend(item.cost)) {
    scene.app.ui.toast('No tienes suficientes monedas.', 'warn');
    return;
  }

  item.buy(scene);
  const pots = Save.rpg().potions || 0;
  scene.app.ui.toast(`🧪 Comprado: ${item.label} (-${item.cost} oro) · Pociones totales: ${pots}`, 'good', 4500);
}
