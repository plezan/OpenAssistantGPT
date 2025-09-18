import { db } from "@/lib/db"

/**
 * Verify that a chatbot exists and return its details with userId for ownership verification
 * Used by API routes that need to validate chatbot access without NextAuth session
 */
export async function getChatbotWithOwnership(chatbotId: string) {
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
 * Verify that a file belongs to a specific chatbot and return file details
 * Used for file-specific operations
 */
export async function getFileWithChatbotOwnership(chatbotId: string, fileId: string) {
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
            userId: true,
        },
    })

    return file
}