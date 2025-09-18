import { db } from "@/lib/db"

/**
 * Get a chatbot by ID for public API routes
 * Used by public routes that only need to verify chatbot existence
 */
export async function getChatbot(chatbotId: string) {
    const chatbot = await db.chatbot.findUnique({
        where: {
            id: chatbotId,
        },
        select: {
            id: true,
            userId: true,
            name: true,
            openaiId: true,
        },
    })

    return chatbot
}

/**
 * Get a file that belongs to a specific chatbot
 * Used for file-specific operations in public API routes
 */
export async function getFileForChatbot(chatbotId: string, fileId: string) {
    const file = await db.file.findFirst({
        where: {
            id: fileId,
            ChatbotFiles: {
                some: {
                    chatbotId: chatbotId,
                },
            },
        },
        select: {
            id: true,
            name: true,
            openAIFileId: true,
            blobUrl: true,
            createdAt: true,
        },
    })

    return file
}