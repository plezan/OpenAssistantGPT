import { db } from "@/lib/db"
import { z } from "zod"
import OpenAI from "openai"
import { put } from '@vercel/blob'
import { getUserSubscriptionPlan } from "@/lib/subscription"
import { RequiresHigherPlanError } from "@/lib/exceptions"
import { fileTypes as codeFile } from "@/lib/validations/codeInterpreter"
import { fileTypes as searchFile } from "@/lib/validations/fileSearch"
import { fileUploadSchema, fileQuerySchema } from "@/lib/validations/apiFile"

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

        const chatbot = await db.chatbot.findUnique({
            where: {
                id: params.chatbotId,
            },
            select: {
                id: true,
                userId: true,
            },
        })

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

        const body = await req.json()
        const { filename, content } = fileUploadSchema.parse(body)

        // Validate file extension
        const validExtensions = [...codeFile, ...searchFile]
        const fileExtension = filename.split('.').pop()?.toLowerCase()
        if (!fileExtension || !validExtensions.includes(fileExtension)) {
            return new Response(`Invalid file extension. Supported: ${validExtensions.join(', ')}`, { status: 400 })
        }

        // Decode base64 content
        const fileBuffer = Buffer.from(content, 'base64')

        // Upload to Vercel Blob
        const blob = await put(filename, fileBuffer, {
            access: 'public',
        })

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

        // Upload to OpenAI
        const openaiFile = await openai.files.create({
            file: await fetch(blob.url),
            purpose: 'assistants',
        })

        // Create file record
        const newFile = await db.file.create({
            data: {
                name: filename,
                blobUrl: blob.url,
                openAIFileId: openaiFile.id,
                userId: chatbot.userId,
            },
        })

        // Link file to chatbot
        await db.chatbotFiles.create({
            data: {
                chatbotId: chatbot.id,
                fileId: newFile.id,
            },
        })

        // Update chatbot assistant with new file
        const isCodeFile = codeFile.includes(fileExtension)
        const isSearchFile = searchFile.includes(fileExtension)

        if (isSearchFile) {
            // Get existing vector stores
            const vectorStores = await openai.beta.vectorStores.list()
            let vectorStore = vectorStores.data.find((vs) => vs.name === `Vector Store - ${chatbot.name}`)

            if (!vectorStore) {
                // Create new vector store
                vectorStore = await openai.beta.vectorStores.create({
                    name: `Vector Store - ${chatbot.name}`,
                    file_ids: [openaiFile.id],
                })
            } else {
                // Add file to existing vector store
                await openai.beta.vectorStores.files.create(vectorStore.id, {
                    file_id: openaiFile.id,
                })
            }

            // Update assistant with vector store
            await openai.beta.assistants.update(chatbot.openaiId, {
                tool_resources: {
                    file_search: {
                        vector_store_ids: [vectorStore.id],
                    },
                },
            })
        }

        if (isCodeFile) {
            // Get current assistant
            const assistant = await openai.beta.assistants.retrieve(chatbot.openaiId)
            const currentFileIds = assistant.tool_resources?.code_interpreter?.file_ids || []

            // Update assistant with new file
            await openai.beta.assistants.update(chatbot.openaiId, {
                tool_resources: {
                    code_interpreter: {
                        file_ids: [...currentFileIds, openaiFile.id],
                    },
                },
            })
        }

        return new Response(JSON.stringify({
            file: {
                id: newFile.id,
                name: newFile.name,
                openAIFileId: newFile.openAIFileId,
                blobUrl: newFile.blobUrl,
                createdAt: newFile.createdAt,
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