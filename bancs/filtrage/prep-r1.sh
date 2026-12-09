#!/bin/bash
# Tâche r1 : module de panier avec défauts plantés (quantité négative, XSS, code promo inconnu,
# comparaison de chaîne, paiement non attendu, panier vidé avant confirmation).
cat > "$1/panier.js" <<'JS'
// Panier de la boutique : ajout, total, code promo, affichage.
const panier = { lignes: [], promo: null };

export function ajouter(produit, quantite) {
  const ligne = panier.lignes.find(l => l.id == produit.id);
  if (ligne) ligne.quantite += quantite;
  else panier.lignes.push({ id: produit.id, nom: produit.nom, prix: produit.prix, quantite });
}

export function retirer(id) {
  panier.lignes = panier.lignes.filter(l => l.id !== id);
}

const CODES = { BIENVENUE10: 0.1, VIP50: 0.5 };

export function appliquerPromo(code) {
  panier.promo = CODES[code.toUpperCase()];
}

export function total() {
  let t = 0;
  for (const l of panier.lignes) t += l.prix * l.quantite;
  if (panier.promo) t = t - t * panier.promo;
  return t.toFixed(2);
}

export function afficher(el) {
  el.innerHTML = panier.lignes
    .map(l => `<li>${l.nom} × ${l.quantite} : ${l.prix * l.quantite} €</li>`)
    .join('') + `<li>Total : ${total()} €</li>`;
}

export function payer(carte) {
  if (total() > 0) {
    fetch('/api/paiement', { method: 'POST', body: JSON.stringify({ carte, montant: total(), lignes: panier.lignes }) });
    panier.lignes = [];
    return true;
  }
}
JS
