# API Files Management - Examples d'utilisation

Ces routes API permettent de gérer les fichiers de connaissance des chatbots.

## Authentification

Toutes les requêtes doivent inclure un header Authorization avec un Bearer token :
```bash
Authorization: Bearer YOUR_API_KEY
```

## Endpoints disponibles

### 1. Lister les fichiers d'un chatbot
**GET** `/api/chatbots/{chatbotId}/files`

```bash
curl -X GET "http://localhost:3000/api/chatbots/CHATBOT_ID/files" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json"
```

**Réponse :**
```json
{
  "files": [
    {
      "id": "file_123",
      "name": "knowledge.pdf",
      "openAIFileId": "file-abc123",
      "blobUrl": "https://blob.url/file.pdf",
      "createdAt": "2024-01-01T12:00:00Z"
    }
  ]
}
```

### 2. Uploader un nouveau fichier
**POST** `/api/chatbots/{chatbotId}/files`

```bash
# D'abord, encoder le fichier en base64
base64 -i mon_fichier.pdf -o fichier.b64

# Puis faire la requête
curl -X POST "http://localhost:3000/api/chatbots/CHATBOT_ID/files" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "filename": "mon_fichier.pdf",
    "content": "JVBERi0xLjQKJdPr6eEKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCjIgMCBvYmoKPDwKL1R5cGUgL1BhZ2VzCi9LaWRzIFszIDAgUl0KL0NvdW50IDEKL01lZGlhQm94IFswIDAgNjEyIDc5Ml0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL1BhZ2UKL1BhcmVudCAyIDAgUgovUmVzb3VyY2VzIDw8Ci9Gb250IDw8Ci9GMSA0IDAgUgo+Pgo+PgovTWVkaWFCb3ggWzAgMCA2MTIgNzkyXQovQ29udGVudHMgNSAwIFIKPj4KZW5kb2JqCjQgMCBvYmoKPDwKL1R5cGUgL0ZvbnQKL1N1YnR5cGUgL1R5cGUxCi9CYXNlRm9udCAvSGVsdmV0aWNhCj4+CmVuZG9iago1IDAgb2JqCjw8Ci9MZW5ndGggNDQKPj4Kc3RyZWFtCkJUCi9GMSAxMiBUZgoyMCA3NTAgVGQKKEhlbGxvIFdvcmxkKSBUagoKRVQKZW5kc3RyZWFtCmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAwMTE1IDAwMDAwIG4gCjAwMDAwMDAyNDUgMDAwMDAgbiAKMDAwMDAwMDMxNCAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMSAwIFIKPj4Kc3RhcnR4cmVmCjQwOQolJUVPRgo="
  }'
```

**Réponse :**
```json
{
  "file": {
    "id": "file_456",
    "name": "mon_fichier.pdf",
    "openAIFileId": "file-def456",
    "blobUrl": "https://blob.url/new_file.pdf",
    "createdAt": "2024-01-01T12:30:00Z"
  }
}
```

### 3. Récupérer les métadonnées d'un fichier
**GET** `/api/chatbots/{chatbotId}/files/{fileId}`

```bash
curl -X GET "http://localhost:3000/api/chatbots/CHATBOT_ID/files/FILE_ID" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json"
```

### 4. Remplacer un fichier
**PUT** `/api/chatbots/{chatbotId}/files/{fileId}`

```bash
curl -X PUT "http://localhost:3000/api/chatbots/CHATBOT_ID/files/FILE_ID" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "filename": "nouveau_nom.pdf",
    "content": "NEW_BASE64_CONTENT_HERE"
  }'
```

### 5. Supprimer un fichier
**DELETE** `/api/chatbots/{chatbotId}/files/{fileId}`

```bash
curl -X DELETE "http://localhost:3000/api/chatbots/CHATBOT_ID/files/FILE_ID" \
  -H "Authorization: Bearer YOUR_API_KEY"
```

**Réponse :**
```json
{
  "deleted": true
}
```

## Types de fichiers supportés

### Code Interpreter
- `pptx`, `csv`, `jpeg`, `jpg`, `gif`, `png`, `tar`, `xlsx`, `xml`, `zip`

### File Search  
- `c`, `cs`, `cpp`, `doc`, `docx`, `html`, `java`, `json`, `md`, `pdf`, `php`, `py`, `rb`, `tex`, `txt`, `css`, `js`, `sh`, `ts`

## Codes d'erreur

- `400` - Requête invalide (extension non supportée, contenu manquant)
- `402` - Limite de fichiers atteinte, upgrade requis
- `404` - Chatbot ou fichier non trouvé
- `422` - Erreurs de validation
- `500` - Erreur serveur

## Exemples avec des vrais fichiers

### Upload d'un fichier CSV
```bash
# Créer un fichier CSV simple
echo "name,age,city
John,25,Paris
Jane,30,Lyon" > data.csv

# L'encoder en base64
CONTENT=$(base64 -i data.csv)

# L'uploader
curl -X POST "http://localhost:3000/api/chatbots/YOUR_CHATBOT_ID/files" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"filename\": \"data.csv\",
    \"content\": \"$CONTENT\"
  }"
```

### Upload d'un fichier Markdown
```bash
# Créer un fichier markdown
echo "# Documentation
Ce fichier contient la documentation du projet.

## Installation
1. Cloner le repo
2. Installer les dépendances" > doc.md

# L'encoder et uploader
CONTENT=$(base64 -i doc.md)
curl -X POST "http://localhost:3000/api/chatbots/YOUR_CHATBOT_ID/files" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"filename\": \"doc.md\",
    \"content\": \"$CONTENT\"
  }"
```