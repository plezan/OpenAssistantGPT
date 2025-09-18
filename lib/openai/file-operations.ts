import OpenAI from "openai"
import { put, del } from '@vercel/blob'
import { db } from "@/lib/db"
import { fileTypes as codeFile } from "@/lib/validations/codeInterpreter"
import { fileTypes as searchFile } from "@/lib/validations/fileSearch"

export interface FileOperationResult {
    success: boolean
    fileId?: string
    blobUrl?: string
    error?: string
}

export async function uploadFileToServices(
    filename: string,
    content: string,
    openai: OpenAI
): Promise<FileOperationResult> {
    try {
        // Decode base64 content
        const fileBuffer = Buffer.from(content, 'base64')

        // Upload to Vercel Blob
        const blob = await put(filename, fileBuffer, {
            access: 'public',
        })

        // Upload to OpenAI
        const openaiFile = await openai.files.create({
            file: await fetch(blob.url),
            purpose: 'assistants',
        })

        return {
            success: true,
            fileId: openaiFile.id,
            blobUrl: blob.url,
        }
    } catch (error) {
        console.error('File upload failed:', error)
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error',
        }
    }
}

export async function deleteFileFromServices(
    openaiFileId: string,
    blobUrl: string,
    openai: OpenAI
): Promise<void> {
    const errors: string[] = []

    // Delete from OpenAI (non-blocking)
    try {
        await openai.files.del(openaiFileId)
    } catch (error) {
        errors.push(`OpenAI deletion failed: ${error}`)
    }

    // Delete from Vercel Blob (non-blocking)
    try {
        await del(blobUrl)
    } catch (error) {
        errors.push(`Blob deletion failed: ${error}`)
    }

    // Log errors but don't throw - these are cleanup operations
    if (errors.length > 0) {
        console.warn('File cleanup warnings:', errors)
    }
}

export async function updateAssistantWithFile(
    chatbotId: string,
    chatbotName: string,
    openaiId: string,
    openaiFileId: string,
    filename: string,
    openai: OpenAI,
    operation: 'add' | 'remove'
): Promise<void> {
    const fileExtension = filename.split('.').pop()?.toLowerCase()
    if (!fileExtension) return

    const isCodeFile = codeFile.includes(fileExtension)
    const isSearchFile = searchFile.includes(fileExtension)

    const assistant = await openai.beta.assistants.retrieve(openaiId)

    if (isCodeFile) {
        const currentFileIds = assistant.tool_resources?.code_interpreter?.file_ids || []
        
        const updatedFileIds = operation === 'add' 
            ? [...currentFileIds, openaiFileId]
            : currentFileIds.filter(id => id !== openaiFileId)
        
        await openai.beta.assistants.update(openaiId, {
            tool_resources: {
                ...assistant.tool_resources,
                code_interpreter: {
                    file_ids: updatedFileIds,
                },
            },
        })
    }

    if (isSearchFile) {
        // Get or create vector store
        const vectorStores = await openai.beta.vectorStores.list()
        let vectorStore = vectorStores.data.find((vs) => vs.name === `Vector Store - ${chatbotName}`)

        if (operation === 'add') {
            if (!vectorStore) {
                vectorStore = await openai.beta.vectorStores.create({
                    name: `Vector Store - ${chatbotName}`,
                    file_ids: [openaiFileId],
                })
            } else {
                await openai.beta.vectorStores.files.create(vectorStore.id, {
                    file_id: openaiFileId,
                })
            }

            // Update assistant with vector store
            await openai.beta.assistants.update(openaiId, {
                tool_resources: {
                    ...assistant.tool_resources,
                    file_search: {
                        vector_store_ids: [vectorStore.id],
                    },
                },
            })
        } else if (operation === 'remove' && vectorStore) {
            try {
                await openai.beta.vectorStores.files.del(vectorStore.id, openaiFileId)
            } catch (error) {
                console.warn(`Could not remove file from vector store: ${error}`)
            }
        }
    }
}