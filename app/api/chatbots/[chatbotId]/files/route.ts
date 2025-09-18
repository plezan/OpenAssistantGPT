import { db } from "@/lib/db"
import { z } from "zod"
import OpenAI from "openai"
import { getUserSubscriptionPlan } from "@/lib/subscription"
import { RequiresHigherPlanError } from "@/lib/exceptions"
import { fileUploadSchema } from "@/lib/validations/apiFile"
import { getChatbotWithOwnership } from "@/lib/auth/chatbot-access"
import { uploadFileToServices, updateAssistantWithFile } from "@/lib/openai/file-operations"

export const maxDuration = 60

const routeContextSchema = z.object({
    params: z.object({
        chatbotId: z.string(),
    }),
})

// GET /api/chatbots/[chatbotId]/files - List all files for a chatbot
export async function GET(
    req: Request,
    context: z.infer<typeof routeContextSchema>
) {
    try {
        const { params } = routeContextSchema.parse(context)

        const chatbot = await getChatbotWithOwnership(params.chatbotId)

        if (!chatbot) {
            return new Response("Chatbot not found", { status: 404 })
        }

        const files = await db.file.findMany({
            where: {
                ChatbotFiles: {
                    some: {
                        chatbotId: params.chatbotId,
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

        return new Response(JSON.stringify({ files }))
    } catch (error) {
        console.error(error)
        return new Response(null, { status: 500 })
    }
}

// POST /api/chatbots/[chatbotId]/files - Upload a new file
export async function POST(
    req: Request,
    context: z.infer<typeof routeContextSchema>
) {
    try {
        const { params } = routeContextSchema.parse(context)

        const chatbot = await db.chatbot.findUnique({
            where: {
                id: params.chatbotId,
            },
            select: {
                id: true,
                userId: true,
                name: true,
                openaiId: true,
            },
        })

        if (!chatbot) {
            return new Response("Chatbot not found", { status: 404 })
        }

        // Validate user subscription plan
        const subscriptionPlan = await getUserSubscriptionPlan(chatbot.userId)
        const fileCount = await db.file.count({
            where: {
                userId: chatbot.userId,
            },
        })

        if (fileCount >= subscriptionPlan.maxFiles) {
            throw new RequiresHigherPlanError()
        }

        const json = await req.json()
        const body = fileUploadSchema.parse(json)

        const { filename, content } = body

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

        // Upload file to both services
        const uploadResult = await uploadFileToServices(filename, content, openai)
        if (!uploadResult.success) {
            return new Response(`File upload failed: ${uploadResult.error}`, { status: 500 })
        }

        // Database transaction for atomic operations
        const result = await db.$transaction(async (tx) => {
            // Create file record
            const newFile = await tx.file.create({
                data: {
                    name: filename,
                    blobUrl: uploadResult.blobUrl!,
                    openAIFileId: uploadResult.fileId!,
                    userId: chatbot.userId,
                },
            })

            // Link file to chatbot
            await tx.chatbotFiles.create({
                data: {
                    chatbotId: chatbot.id,
                    fileId: newFile.id,
                },
            })

            return newFile
        })

        // Update OpenAI assistant (outside transaction as it's external service)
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
        } catch (error) {
            console.error('Failed to update assistant:', error)
            // Continue - file is still usable even if assistant update fails
        }

        return new Response(JSON.stringify({
            file: {
                id: result.id,
                name: result.name,
                openAIFileId: result.openAIFileId,
                blobUrl: result.blobUrl,
                createdAt: result.createdAt,
            },
        }), { status: 201 })

    } catch (error) {
        console.error(error)

        if (error instanceof z.ZodError) {
            return new Response(JSON.stringify(error.issues), { status: 422 })
        }

        if (error instanceof RequiresHigherPlanError) {
            return new Response("Requires Higher plan", { status: 402 })
        }

        return new Response(null, { status: 500 })
    }
}