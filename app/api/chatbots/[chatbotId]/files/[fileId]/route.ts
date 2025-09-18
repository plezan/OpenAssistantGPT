import { db } from "@/lib/db"
import { z } from "zod"
import OpenAI from "openai"
import { fileUpdateSchema } from "@/lib/validations/apiFile"
import { getFileWithChatbotOwnership } from "@/lib/auth/chatbot-access"
import { uploadFileToServices, deleteFileFromServices, updateAssistantWithFile } from "@/lib/openai/file-operations"

export const maxDuration = 60

const routeContextSchema = z.object({
    params: z.object({
        chatbotId: z.string(),
        fileId: z.string(),
    }),
})


// GET /api/chatbots/[chatbotId]/files/[fileId] - Get file metadata
export async function GET(
    req: Request,
    context: z.infer<typeof routeContextSchema>
) {
    try {
        const { params } = routeContextSchema.parse(context)

        const file = await getFileWithChatbotOwnership(params.chatbotId, params.fileId)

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

        const file = await getFileWithChatbotOwnership(params.chatbotId, params.fileId)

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

        // Delete old file from OpenAI
        try {
            await openai.files.del(file.openAIFileId)
        } catch (error) {
            console.log(`Could not delete OpenAI file ${file.openAIFileId}:`, error)
        }

        // Delete old file from Vercel Blob
        try {
            await del(file.blobUrl)
        } catch (error) {
            console.log(`Could not delete blob file ${file.blobUrl}:`, error)
        }

        // Decode base64 content and upload new file
        const fileBuffer = Buffer.from(content, 'base64')
        const blob = await put(filename, fileBuffer, {
            access: 'public',
        })

        // Upload new file to OpenAI
        const newOpenaiFile = await openai.files.create({
            file: await fetch(blob.url),
            purpose: 'assistants',
        })

        // Update file record
        const updatedFile = await db.file.update({
            where: {
                id: params.fileId,
            },
            data: {
                name: filename,
                blobUrl: blob.url,
                openAIFileId: newOpenaiFile.id,
            },
        })

        // Update chatbot assistant
        const oldExtension = file.name.split('.').pop()?.toLowerCase()
        const isOldCodeFile = oldExtension && codeFile.includes(oldExtension)
        const isOldSearchFile = oldExtension && searchFile.includes(oldExtension)
        const isNewCodeFile = codeFile.includes(fileExtension)
        const isNewSearchFile = searchFile.includes(fileExtension)

        // Remove from old tool resources
        const assistant = await openai.beta.assistants.retrieve(chatbot.openaiId)

        if (isOldCodeFile) {
            const currentFileIds = assistant.tool_resources?.code_interpreter?.file_ids || []
            const updatedFileIds = currentFileIds.filter(id => id !== file.openAIFileId)
            
            await openai.beta.assistants.update(chatbot.openaiId, {
                tool_resources: {
                    ...assistant.tool_resources,
                    code_interpreter: {
                        file_ids: updatedFileIds,
                    },
                },
            })
        }

        if (isOldSearchFile) {
            // Remove from vector store
            const vectorStores = await openai.beta.vectorStores.list()
            const vectorStore = vectorStores.data.find((vs) => vs.name === `Vector Store - ${chatbot.name}`)
            
            if (vectorStore) {
                try {
                    await openai.beta.vectorStores.files.del(vectorStore.id, file.openAIFileId)
                } catch (error) {
                    console.log(`Could not remove file from vector store:`, error)
                }
            }
        }

        // Add to new tool resources
        if (isNewCodeFile) {
            const currentFileIds = assistant.tool_resources?.code_interpreter?.file_ids || []
            
            await openai.beta.assistants.update(chatbot.openaiId, {
                tool_resources: {
                    ...assistant.tool_resources,
                    code_interpreter: {
                        file_ids: [...currentFileIds, newOpenaiFile.id],
                    },
                },
            })
        }

        if (isNewSearchFile) {
            // Add to vector store
            const vectorStores = await openai.beta.vectorStores.list()
            let vectorStore = vectorStores.data.find((vs) => vs.name === `Vector Store - ${chatbot.name}`)

            if (!vectorStore) {
                vectorStore = await openai.beta.vectorStores.create({
                    name: `Vector Store - ${chatbot.name}`,
                    file_ids: [newOpenaiFile.id],
                })
            } else {
                await openai.beta.vectorStores.files.create(vectorStore.id, {
                    file_id: newOpenaiFile.id,
                })
            }

            await openai.beta.assistants.update(chatbot.openaiId, {
                tool_resources: {
                    ...assistant.tool_resources,
                    file_search: {
                        vector_store_ids: [vectorStore.id],
                    },
                },
            })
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
    req: Request,
    context: z.infer<typeof routeContextSchema>
) {
    try {
        const { params } = routeContextSchema.parse(context)

        const file = await getFileWithChatbotOwnership(params.chatbotId, params.fileId)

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

        // Remove from OpenAI assistant
        const fileExtension = file.name.split('.').pop()?.toLowerCase()
        const isCodeFile = fileExtension && codeFile.includes(fileExtension)
        const isSearchFile = fileExtension && searchFile.includes(fileExtension)

        if (isCodeFile) {
            const assistant = await openai.beta.assistants.retrieve(chatbot.openaiId)
            const currentFileIds = assistant.tool_resources?.code_interpreter?.file_ids || []
            const updatedFileIds = currentFileIds.filter(id => id !== file.openAIFileId)
            
            await openai.beta.assistants.update(chatbot.openaiId, {
                tool_resources: {
                    ...assistant.tool_resources,
                    code_interpreter: {
                        file_ids: updatedFileIds,
                    },
                },
            })
        }

        if (isSearchFile) {
            // Remove from vector store
            const vectorStores = await openai.beta.vectorStores.list()
            const vectorStore = vectorStores.data.find((vs) => vs.name === `Vector Store - ${chatbot.name}`)
            
            if (vectorStore) {
                try {
                    await openai.beta.vectorStores.files.del(vectorStore.id, file.openAIFileId)
                } catch (error) {
                    console.log(`Could not remove file from vector store:`, error)
                }
            }
        }

        // Delete from OpenAI
        try {
            await openai.files.del(file.openAIFileId)
        } catch (error) {
            console.log(`Could not delete OpenAI file ${file.openAIFileId}:`, error)
        }

        // Delete from Vercel Blob
        try {
            await del(file.blobUrl)
        } catch (error) {
            console.log(`Could not delete blob file ${file.blobUrl}:`, error)
        }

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