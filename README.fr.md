# pulse

[English](README.md) · [Русский](README.ru.md) · [Español](README.es.md) · **Français**

Un mod pour Claude Code dans le terminal : il indique quand chaque réponse est arrivée et quelle part du contexte et des limites de votre abonnement est utilisée.

![pulse : l’heure sous chaque réponse, l’anneau de contexte et le panneau de consommation](assets/screenshot.png)

- **L’heure sous chaque réponse.** Un bouton `◷ 14:32` sous le dernier texte de chaque réponse. Un clic affiche les secondes, la date, la durée de la réponse et le remplissage du contexte à ce moment-là.
- **Anneau de contexte dans la barre d’état.** `○ ◔ ◑ ◕ ●` avec un pourcentage, à droite de la ligne du bas. Le pourcentage porte sur la fenêtre où travaille la session : celle de l’auto-compaction si une plus petite est définie (`CLAUDE_CODE_AUTO_COMPACT_WINDOW` ou les réglages), sinon celle du modèle. Un clic ouvre le panneau **Consommation** :
  - le contexte, détaillé par catégorie ;
  - les limites de l’abonnement (5 heures, semaine) avec le temps restant avant chaque réinitialisation ;
  - les agents : chaque sous-agent de la session avec sa tâche, son type, son modèle, son effort, sa durée et sa part de la session ; un clic affiche ses jetons et son rapport. Les agents terminés restent dans la liste ;
  - ce qui consomme les limites : la conversation principale et chaque type de sous-agent ;
  - les jetons de la session.
- **Ligne d’état.** Modèle | effort | branche git, commit, `↑`/`↓` commits à pousser ou à récupérer | `+ajoutées -supprimées ?nouveaux`, et le dossier en dessous.

Il ne coûte rien : les chiffres arrivent avec les réponses du modèle, et le détail du contexte est une estimation locale. Montants et parts sont l’estimation de Claude Code lui-même aux prix de l’API ; `≈` les signale quand un modèle sans prix connu a été compté au tarif d’un autre.

## Installation

Dans Claude Code, dans le terminal :

```
/plugin install pulse --marketplace MSSergeev/pulse
```

Répondez `y` pour ajouter le marketplace, puis choisissez la portée (en général user) et la langue. Depuis un shell :

```
claude plugin install pulse --marketplace MSSergeev/pulse
```

Dans l’application de bureau : + à côté de la zone de saisie → Plugins → Add marketplace `MSSergeev/pulse` → Add plugin.

Mise à jour : `claude plugin update pulse@pulse`.

## Langue

Anglais, espagnol, français et russe. L’installation demande laquelle utiliser ; pour la changer ensuite, `/config`, à la ligne de pulse. Le choix est enregistré dans `~/.claude/settings.json` et vaut pour toutes les sessions.

`auto`, le réglage par défaut, prend la langue de réponse de Claude Code (le réglage `language`), puis la langue du système (`LC_ALL`, `LC_MESSAGES`, `LANG`), et à défaut l’anglais.

## Options

Dans `/config`, sur les lignes de pulse :

- **Fuseau horaire** des heures de réponse et des réinitialisations : un nom de fuseau (`Europe/Paris`), `UTC` ou un décalage (`+01:00`). Vide : celui de la machine.
- **Ligne d’état** : activée par défaut ; pulse dessine alors la ligne à la place de la sortie d’une commande `statusLine`. Désactivez-la pour garder la vôtre.

## Prérequis

- Claude Code avec la prise en charge des mods (testé sur la 2.1.299 et suivantes).
- `python3`, pour les jetons de la session.

---

Une erreur dans une traduction ? Ouvrez une issue ou une pull request.
- `git`, pour la ligne d’état.
