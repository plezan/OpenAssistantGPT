import { db } from "@/lib/db"
import { z } from "zod"
import OpenAI from "openai"
import { fileTypes as codeFile } from "@/lib/validations/codeInterpreter"
import { fileTypes as searchFile } from "@/lib/validations/fileSearch"
import { fileUpdateSchema } from "@/lib/validations/apiFile"
import { uploadFileToServices, deleteFileFromServices, updateAssistantWithFile } from "@/lib/openai/file-operations"
import { getFileForChatbot } from "@/lib/auth/chatbot-access"

export const maxDuration = 60

const routeContextSchema = z.object({
    params: z.object({
        chatbotId: z.string(),
        fileId: z.string(),
    }),
})

export async function OPTIONS(req: Request) {
    return new Response('Ok', { status: 200 })
}


// GET /api/chatbots/[chatbotId]/files/[fileId] - Get file metadata
export async function GET(
    _req: Request,
    context: z.infer<typeof routeContextSchema>
) {
    try {
        const { params } = routeContextSchema.parse(context)

        const file = await getFileForChatbot(params.chatbotId, params.fileId)

        if (!file) {
            return new Response("File not found", { status: 404 })
        }

        return new Response(JSON.stringify({
            file: {
                id: file.id,
                name: file.name,
                openAIFileId: file.openAIFileId,
                blobUrl: file.blobUrl,
                createdAt: file.createdAt,
            },
        }))
    } catch (error) {
        console.error(error)
        return new Response(null, { status: 500 })
    }
}

// PUT /api/chatbots/[chatbotId]/files/[fileId] - Replace file completely
export async function PUT(
    req: Request,
    context: z.infer<typeof routeContextSchema>
) {
    try {
        const { params } = routeContextSchema.parse(context)

        const file = await getFileForChatbot(params.chatbotId, params.fileId)

        if (!file) {
            return new Response("File not found", { status: 404 })
        }

        // Get chatbot details
        const chatbot = await db.chatbot.findUnique({
            where: { id: params.chatbotId },
            select: { id: true, userId: true, name: true, openaiId: true }
        })

        if (!chatbot) {
            return new Response("Chatbot not found", { status: 404 })
        }

        const json = await req.json()
        const body = fileUpdateSchema.parse(json)
        const { filename, content } = body

        // Validate file extension
        const validExtensions = [...codeFile, ...searchFile]
        const fileExtension = filename.split('.').pop()?.toLowerCase()
        if (!fileExtension || !validExtensions.includes(fileExtension)) {
            return new Response(`Invalid file extension. Supported: ${validExtensions.join(', ')}`, { status: 400 })
        }

        // Get OpenAI config
        const openAIConfig = await db.openAIConfig.findUnique({
            where: {
                userId: chatbot.userId,
            },
            select: {
                globalAPIKey: true,
            },
        })

        if (!openAIConfig?.globalAPIKey) {
            return new Response("Missing OpenAI API key", { status: 400 })
        }

        const openai = new OpenAI({
            apiKey: openAIConfig.globalAPIKey,
        })

        // Remove file from OpenAI assistant first
        try {
            await updateAssistantWithFile(
                chatbot.id,
                chatbot.name,
                chatbot.openaiId,
                file.openAIFileId,
                file.name,
                openai,
                'remove'
            )
        } catch (error: unknown) {
            console.warn('Failed to remove file from assistant:', error)
        }

        // Delete old files from services
        await deleteFileFromServices(file.openAIFileId, file.blobUrl, openai)

        // Upload new file to both services
        const uploadResult = await uploadFileToServices(filename, content, openai)
        if (!uploadResult.success) {
            return new Response(`File upload failed: ${uploadResult.error}`, { status: 500 })
        }

        // Update file record in database
        const updatedFile = await db.file.update({
            where: {
                id: params.fileId,
            },
            data: {
                name: filename,
                blobUrl: uploadResult.blobUrl!,
                openAIFileId: uploadResult.fileId!,
            },
        })

        // Add new file to OpenAI assistant
        try {
            await updateAssistantWithFile(
                chatbot.id,
                chatbot.name,
                chatbot.openaiId,
                uploadResult.fileId!,
                filename,
                openai,
                'add'
            )
        } catch (error: unknown) {
            console.error('Failed to add file to assistant:', error)
            // Continue - file is still updated even if assistant update fails
        }

        return new Response(JSON.stringify({
            file: {
                id: updatedFile.id,
                name: updatedFile.name,
                openAIFileId: updatedFile.openAIFileId,
                blobUrl: updatedFile.blobUrl,
                createdAt: updatedFile.createdAt,
            },
        }))

    } catch (error) {
        console.error(error)

        if (error instanceof z.ZodError) {
            return new Response(JSON.stringify(error.issues), { status: 422 })
        }

        return new Response(null, { status: 500 })
    }
}

// DELETE /api/chatbots/[chatbotId]/files/[fileId] - Delete file
export async function DELETE(
    _req: Request,
    context: z.infer<typeof routeContextSchema>
) {
    try {
        const { params } = routeContextSchema.parse(context)

        const file = await getFileForChatbot(params.chatbotId, params.fileId)

        if (!file) {
            return new Response("File not found", { status: 404 })
        }

        // Get chatbot details
        const chatbot = await db.chatbot.findUnique({
            where: { id: params.chatbotId },
            select: { id: true, userId: true, name: true, openaiId: true }
        })

        if (!chatbot) {
            return new Response("Chatbot not found", { status: 404 })
        }

        // Get OpenAI config
        const openAIConfig = await db.openAIConfig.findUnique({
            where: {
                userId: chatbot.userId,
            },
            select: {
                globalAPIKey: true,
            },
        })

        if (!openAIConfig?.globalAPIKey) {
            return new Response("Missing OpenAI API key", { status: 400 })
        }

        const openai = new OpenAI({
            apiKey: openAIConfig.globalAPIKey,
        })

        // Remove file from OpenAI assistant
        try {
            await updateAssistantWithFile(
                chatbot.id,
                chatbot.name,
                chatbot.openaiId,
                file.openAIFileId,
                file.name,
                openai,
                'remove'
            )
        } catch (error: unknown) {
            console.warn('Failed to remove file from assistant:', error)
        }

        // Delete files from services
        await deleteFileFromServices(file.openAIFileId, file.blobUrl, openai)

        // Delete from database
        await db.chatbotFiles.deleteMany({
            where: {
                fileId: params.fileId,
                chatbotId: params.chatbotId,
            },
        })

        await db.file.delete({
            where: {
                id: params.fileId,
            },
        })

        return new Response(JSON.stringify({ deleted: true }))

    } catch (error) {
        console.error(error)
        return new Response(null, { status: 500 })
    }
}