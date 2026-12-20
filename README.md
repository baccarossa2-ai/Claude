# netshare

Fai usare a **una sola applicazione** la rete e la connessione di un tuo server.
Solo Linux, si installa con `curl`.

## Come funziona
1. Apri netshare → **Condividi un'applicazione**.
2. Scegli: **app desktop**, **app web** (un sito, aperto come finestra-app) o **altro** (un comando).
3. Il server si accende (WireGuard). Sul tuo PC viene creata una rete privata la cui **unica uscita** è il tunnel verso il server, e l'app parte lì dentro: **tutto** il suo traffico esce dal server. Vale per TCP **e UDP**: chiamate, giochi, QUIC, DNS. Se il tunnel cade, l'app resta senza rete: nessuna fuga sulla tua connessione.
4. Il server resta acceso finché l'app è aperta. Puoi staccarlo prima con **Interrompi condivisione** (o Ctrl+C). Più app condivise insieme usano lo stesso server.
5. Quando chiudi l'ultima app condivisa, **dopo 15 secondi** la condivisione si interrompe e il server si spegne.

## Installazione
Sul tuo PC:
```bash
curl -fsSL https://raw.githubusercontent.com/baccarossa2-ai/claude/netshare/install.sh | bash
```
Sulla macchina server (quella di cui userai la rete):
```bash
curl -fsSL https://raw.githubusercontent.com/baccarossa2-ai/claude/netshare/install.sh | bash -s -- --server
```
L'installer funziona solo su Linux e si rifiuta di andare avanti sugli altri sistemi.

## Server gratuito
netshare funziona con qualsiasi macchina Linux raggiungibile in SSH:
- **Oracle Cloud Always Free**: VM gratuite (VM.Standard.E2.1.Micro, oppure Arm Ampere se c'è capacità disponibile). Apri la porta 22 nella "Security List".
- **Google Cloud free tier** (e2-micro), oppure un PC/Raspberry a casa tua o di un amico.

## Comandi
```
netshare                 menu (grafico con zenity, altrimenti nel terminale)
netshare setup           configura il server (crea la chiave SSH e la copia sul server)
netshare test            prova la connessione e mostra l'IP del server
netshare app Firefox     condividi un'app desktop per nome (o un comando)
netshare web web.whatsapp.com
```

## Accendere/spegnere anche la macchina (facoltativo)
Il tunnel si accende e si spegne sempre da solo. Se vuoi che si accenda e si spenga anche la **macchina** server, imposta in `~/.config/netshare/config.json`:
```json
"on_start": "oci compute instance action --action START --instance-id ocid1...",
"on_stop":  "oci compute instance action --action SOFTSTOP --instance-id ocid1..."
```
(qualsiasi comando va bene: API cloud, `wakeonlan`, ecc.). netshare aspetta che la macchina risponda in SSH prima di partire.

## Porte da aprire sul server
- **TCP 22** (SSH): serve a netshare per accendere e spegnere il server.
- **UDP 51820** (WireGuard): il tunnel vero e proprio. Su Oracle Cloud vanno aperte nella *Security List* della VCN.

## Requisiti
- Linux con kernel ≥ 5.6 (WireGuard integrato). Sui kernel più vecchi o nei container l'installer usa `wireguard-go`.
- `sudo`: l'installer aggiunge una regola che permette **solo** l'helper di netshare senza password. L'app condivisa gira sempre con il tuo utente, mai come root.

## Limiti
- I browser partono con un **profilo separato** (niente login/estensioni del profilo normale): altrimenti il browser già aperto ignorerebbe la condivisione.
- Le app "a istanza unica" già aperte passano il lavoro alla finestra esistente, che è fuori dal tunnel: chiudile prima di condividerle.
- Solo IPv4 nel tunnel: le app che provano IPv6 ripiegano su IPv4. IPv6 non esce dalla tua connessione.
